package api

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"io"
	"log"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
	"sync"
	"time"

	"github.com/pocketbase/pocketbase/apis"
	"github.com/pocketbase/pocketbase/core"
	"github.com/pocketbase/pocketbase/tools/archive"
	"github.com/pocketbase/pocketbase/tools/filesystem"
)

// Automatic copies of the whole database, as PocketBase zips in pb_data/backups. They
// hold everything, the login and the webhook included: only PocketBase's own backups
// API hands them out, to a superuser.
const (
	copyDaily     = "daily"
	copyMigration = "migration" // before an update of the app changes the database
	copyImport    = "import"    // before a backup file is imported
	copyPrefix    = "earnport_"

	copySchedule = "0 5 * * *" // before the daily routine
)

// retention says which copies of a kind stay: always the latest `min`, and older ones
// up to `days`, while all of them fit in `bytes`.
type retention struct {
	min   int
	days  int
	bytes int64
}

var copyRetention = map[string]retention{
	copyDaily:     {min: 7},
	copyMigration: {min: 3, days: 30, bytes: 500 << 20},
	copyImport:    {min: 3, days: 30, bytes: 500 << 20},
}

// copying is held while a copy is made, so that they take turns.
var copying sync.Mutex

// copyFailureKey starts the keys of app.Store() that hold the last failure of each
// kind, so that one never hides another. A restart clears them, and makes the daily copy
// again when it is late.
const copyFailureKey = "earnport_copy_failure_"

type copyFailure struct {
	At     time.Time `json:"at"`
	Kind   string    `json:"kind"`
	Reason string    `json:"reason"`
}

type copyInfo struct {
	Name string    `json:"name"`
	Kind string    `json:"kind"`
	At   time.Time `json:"at"`
	Size int64     `json:"size"`
}

type copyStatus struct {
	Last     *copyInfo     `json:"last"`
	Failures []copyFailure `json:"failures"` // one of each kind at most
	Count    int           `json:"count"`
	Size     int64         `json:"size"` // of all of them
}

// A copy is told by its name alone, to the millisecond: the time of a file changes when
// the folder is moved. The one made before migrations ends with a fingerprint of the
// database, which tells whether it was already copied as it is.
var (
	copyNames     = regexp.MustCompile(`^earnport_(daily|import|migration)_(\d{8}_\d{6})_(\d{3})(?:_([0-9a-f]{12}))?\.zip$`)
	copyLeftovers = regexp.MustCompile(`^earnport_(daily|import|migration)_\d{8}_\d{6}_\d{3}(_[0-9a-f]{12})?\.zip(\.attrs)?(\.[0-9a-f]+)?\.tmp$`)
)

func copyName(kind string, at time.Time, fingerprint string) string {
	name := copyPrefix + kind + "_" + strings.Replace(at.Format("20060102_150405.000"), ".", "_", 1)
	if fingerprint != "" {
		name += "_" + fingerprint
	}
	return name + ".zip"
}

func parseCopyName(name string) (info copyInfo, fingerprint string, ok bool) {
	m := copyNames.FindStringSubmatch(name)
	if m == nil || (m[1] == copyMigration) != (m[4] != "") {
		return copyInfo{}, "", false
	}
	at, err := time.ParseInLocation("20060102_150405.000", m[2]+"."+m[3], time.Local)
	return copyInfo{Name: name, Kind: m[1], At: at}, m[4], err == nil
}

// createCopy makes a copy now and drops the old ones of its kind. Writes wait while it
// is made.
func createCopy(app core.App, kind string) (string, error) {
	copying.Lock()
	defer copying.Unlock()
	start := time.Now()
	name := copyName(kind, start, "")
	if err := app.CreateBackup(context.Background(), name); err != nil {
		copyFailed(app, kind, err)
		return "", err
	}
	// Readable by the app only, wherever the folder is mounted.
	_ = os.Chmod(filepath.Join(app.DataDir(), core.LocalBackupsDirName, name), 0o600)
	// The disk takes copies again. What was not copied before a migration stays told.
	app.Store().Remove(copyFailureKey + copyDaily)
	app.Store().Remove(copyFailureKey + copyImport)
	app.Logger().Info("database copied", "name", name, "took", time.Since(start).String())

	fsys, err := app.NewBackupsFilesystem()
	if err == nil {
		defer fsys.Close()
		err = pruneCopies(fsys, kind, start)
	}
	if err != nil {
		app.Logger().Warn("old copies not removed", "err", err)
	}
	return name, nil
}

func copyFailed(app core.App, kind string, err error) {
	app.Store().Set(copyFailureKey+kind, copyFailure{time.Now(), kind, diskReason(err)})
	log.Printf("COPY FAILED (%s): %v", kind, err)
	if app.IsBootstrapped() {
		app.Logger().Error("database copy failed", "kind", kind, "err", err)
	}
}

// listCopies returns the copies made here, newest first. Any other file of the folder,
// such as those made in the PocketBase Admin, is left alone.
func listCopies(fsys *filesystem.System) ([]copyInfo, error) {
	files, err := fsys.List(copyPrefix)
	if err != nil {
		return nil, err
	}
	var copies []copyInfo
	for _, f := range files {
		if info, _, ok := parseCopyName(f.Key); ok {
			info.Size = f.Size
			copies = append(copies, info)
		}
	}
	slices.SortFunc(copies, func(a, b copyInfo) int { return b.At.Compare(a.At) })
	return copies, nil
}

// staleCopies picks the ones to drop among the copies of a kind, newest first. Over the
// limit of disk the middle ones go first: the oldest is the state before a series of
// imports, or of failed updates.
func staleCopies(copies []copyInfo, r retention, now time.Time) []copyInfo {
	if len(copies) <= r.min {
		return nil
	}
	var stale, older []copyInfo
	var size int64
	for i, c := range copies {
		if i >= r.min {
			if now.Sub(c.At) > time.Duration(r.days)*24*time.Hour || r.days == 0 {
				stale = append(stale, c)
				continue
			}
			older = append(older, c)
		}
		size += c.Size
	}
	for size > r.bytes && len(older) > 0 {
		at := max(0, len(older)-2)
		size -= older[at].Size
		stale = append(stale, older[at])
		older = slices.Delete(older, at, at+1)
	}
	return stale
}

func pruneCopies(fsys *filesystem.System, kind string, now time.Time) error {
	copies, err := listCopies(fsys)
	if err != nil {
		return err
	}
	copies = slices.DeleteFunc(copies, func(c copyInfo) bool { return c.Kind != kind })
	for _, c := range staleCopies(copies, copyRetention[kind], now) {
		if err := fsys.Delete(c.Name); err != nil {
			return err
		}
	}
	// What a copy cut short by a crash or a full disk left behind.
	files, err := fsys.List(copyPrefix)
	if err != nil {
		return err
	}
	for _, f := range files {
		if copyLeftovers.MatchString(f.Key) {
			if err := fsys.Delete(f.Key); err != nil {
				return err
			}
		}
	}
	return nil
}

func readCopyStatus(app core.App) (copyStatus, error) {
	status := copyStatus{Failures: []copyFailure{}}
	for _, kind := range []string{copyMigration, copyImport, copyDaily} {
		if failure, ok := app.Store().Get(copyFailureKey + kind).(copyFailure); ok {
			status.Failures = append(status.Failures, failure)
		}
	}
	fsys, err := app.NewBackupsFilesystem()
	if err != nil {
		return status, err
	}
	defer fsys.Close()
	copies, err := listCopies(fsys)
	if err != nil {
		return status, err
	}
	status.Count = len(copies)
	for _, c := range copies {
		status.Size += c.Size
	}
	if len(copies) > 0 {
		status.Last = &copies[0]
	}
	return status, nil
}

// dailyCopyLate tells whether the server was off when the daily copy was due.
func dailyCopyLate(app core.App, now time.Time) bool {
	fsys, err := app.NewBackupsFilesystem()
	if err != nil {
		return true // the copy will tell why
	}
	defer fsys.Close()
	copies, err := listCopies(fsys)
	if err != nil {
		return true
	}
	return !slices.ContainsFunc(copies, func(c copyInfo) bool {
		age := now.Sub(c.At)
		// One from the future, made with the clock wrong, says nothing.
		return c.Kind == copyDaily && age > -time.Minute && age < 24*time.Hour
	})
}

// copyBeforeMigrations copies the database when this version of the app, or of
// PocketBase, is about to change it. It runs before anything opens the database, as
// PocketBase applies its own migrations while it starts. A failure is told in the log
// and in Config but does not stop the start: each migration is all or nothing, and an
// app that does not open could not say what is wrong. When a migration fails the app
// starts over again and again: the same database is copied only once.
func copyBeforeMigrations(app core.App) {
	pending, err := pendingMigrations(app)
	if err != nil {
		// Not knowing, it is copied.
		log.Printf("could not read the applied migrations: %v", err)
	} else if pending == 0 {
		return
	}
	copying.Lock()
	defer copying.Unlock()
	start := time.Now()
	fingerprint, err := databaseFingerprint(app.DataDir())
	if err != nil {
		copyFailed(app, copyMigration, err)
		return
	}
	if latestFingerprint(app.DataDir()) == fingerprint {
		log.Printf("the database is already copied as it is, before %d migration(s)", pending)
		return
	}
	log.Printf("copying the database before %d migration(s)", pending)
	if err := copyClosedDatabase(app.DataDir(), copyName(copyMigration, start, fingerprint), start); err != nil {
		copyFailed(app, copyMigration, err)
		return
	}
	log.Printf("database copied in %s", time.Since(start).Round(time.Millisecond))
}

// databaseFingerprint tells one state of the closed database from another, the log of
// writes left by a crash included. It covers the data and not only the applied migrations, so going back to an older version of the
// app, using it and updating again makes a new copy.
func databaseFingerprint(dataDir string) (string, error) {
	sum := sha256.New()
	for _, name := range []string{"data.db", "data.db-wal"} {
		f, err := os.Open(filepath.Join(dataDir, name))
		if os.IsNotExist(err) {
			continue
		}
		if err != nil {
			return "", err
		}
		_, err = io.Copy(sum, f)
		f.Close()
		if err != nil {
			return "", err
		}
	}
	return hex.EncodeToString(sum.Sum(nil))[:12], nil
}

// latestFingerprint is the one of the latest copy made before migrations, "" for none.
func latestFingerprint(dataDir string) string {
	files, err := os.ReadDir(filepath.Join(dataDir, core.LocalBackupsDirName))
	if err != nil {
		return ""
	}
	var latest time.Time
	fingerprint := ""
	for _, f := range files {
		if info, sum, ok := parseCopyName(f.Name()); ok && sum != "" && info.At.After(latest) {
			latest, fingerprint = info.At, sum
		}
	}
	return fingerprint
}

// pendingMigrations counts the migrations not yet applied, 0 on a fresh install.
func pendingMigrations(app core.App) (int, error) {
	path := filepath.Join(app.DataDir(), "data.db")
	if _, err := os.Stat(path); os.IsNotExist(err) {
		return 0, nil
	} else if err != nil {
		return 0, err
	}
	db, err := core.DefaultDBConnect(path)
	if err != nil {
		return 0, err
	}
	defer db.Close()
	var files []string
	if err := db.Select("file").From(core.DefaultMigrationsTable).Column(&files); err != nil {
		return 0, err
	}
	applied := map[string]bool{}
	for _, f := range files {
		applied[f] = true
	}
	pending := 0
	for _, m := range slices.Concat(core.SystemMigrations.Items(), core.AppMigrations.Items()) {
		if !applied[m.File] {
			pending++
		}
	}
	return pending, nil
}

// copyClosedDatabase makes the same zip as PocketBase, which can only make one after
// opening the database.
func copyClosedDatabase(dataDir, name string, now time.Time) error {
	dir := filepath.Join(dataDir, core.LocalBackupsDirName)
	dest := filepath.Join(dir, name)
	// Written beside its final place, which may be another disk.
	tmp := dest + ".tmp"
	err := archive.Create(dataDir, tmp,
		core.LocalBackupsDirName, core.LocalTempDirName, core.LocalNotifyDirName, core.LocalAutocertCacheDirName, "lost+found")
	if err != nil {
		_ = os.Remove(tmp)
		return err
	}
	_ = os.Chmod(tmp, 0o600)
	if err := os.Rename(tmp, dest); err != nil {
		return err
	}
	fsys, err := filesystem.NewLocal(dir)
	if err != nil {
		return err
	}
	defer fsys.Close()
	if err := pruneCopies(fsys, copyMigration, now); err != nil {
		log.Printf("old copies not removed: %v", err)
	}
	return nil
}

// registerCopies wires the copies: before migrations, daily and on demand.
//
//	GET  /api/maintenance/copy -> the last copy, and why the latest one failed
//	POST /api/maintenance/copy -> makes one now
func registerCopies(app core.App) {
	app.OnBootstrap().BindFunc(func(e *core.BootstrapEvent) error {
		copyBeforeMigrations(e.App)
		return e.Next()
	})
	app.Cron().MustAdd("dailyCopy", copySchedule, func() { _, _ = createCopy(app, copyDaily) })
	// One being made is not cut short.
	app.OnTerminate().BindFunc(func(e *core.TerminateEvent) error {
		copying.Lock()
		defer copying.Unlock()
		return e.Next()
	})
	app.OnServe().BindFunc(func(e *core.ServeEvent) error {
		// Once the server accepts requests, when this is called: a copy holds back the
		// writes that the start still makes.
		baseContext := e.Server.BaseContext
		e.Server.BaseContext = func(l net.Listener) context.Context {
			go func() {
				if dailyCopyLate(app, time.Now()) {
					_, _ = createCopy(app, copyDaily)
				}
			}()
			if baseContext == nil {
				return context.Background()
			}
			return baseContext(l)
		}
		status := func(re *core.RequestEvent) error {
			s, err := readCopyStatus(app)
			if err != nil {
				return apis.NewApiError(http.StatusUnprocessableEntity, "não foi possível ler as cópias: "+diskReason(err), nil)
			}
			return re.JSON(http.StatusOK, s)
		}
		e.Router.GET("/api/maintenance/copy", status).Bind(apis.RequireSuperuserAuth())
		e.Router.POST("/api/maintenance/copy", func(re *core.RequestEvent) error {
			// A failure is part of the status.
			_, _ = createCopy(app, copyDaily)
			return status(re)
		}).Bind(apis.RequireSuperuserAuth())
		return e.Next()
	})
}
