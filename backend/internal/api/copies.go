package api

import (
	"context"
	"log"
	"net/http"
	"os"
	"path/filepath"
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
	copyOverwrite = "overwrite" // before a backup file replaces everything
	copyPrefix    = "earnport_"

	copySchedule = "0 5 * * *" // before the daily routine
)

// copyKeep is how many copies of each kind stay: the disk holds 13 at most.
var copyKeep = map[string]int{copyDaily: 7, copyMigration: 3, copyOverwrite: 3}

// copying is held while a copy is made, so that they take turns.
var copying sync.Mutex

// copyFailureKey is where app.Store() keeps the last failure until a copy succeeds. A
// restart clears it, and makes the daily copy again when it is late.
const copyFailureKey = "earnport_copy_failure"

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
	Last    *copyInfo    `json:"last"`
	Failure *copyFailure `json:"failure"` // of the latest copy, null when it went well
	Count   int          `json:"count"`
	Size    int64        `json:"size"` // of all of them
}

func copyName(kind string, at time.Time) string {
	return copyPrefix + kind + "_" + at.Format("20060102_150405") + ".zip"
}

// createCopy makes a copy now and drops the oldest of its kind. Writes wait while it
// is made.
func createCopy(app core.App, kind string) (string, error) {
	copying.Lock()
	defer copying.Unlock()
	start := time.Now()
	name := copyName(kind, start)
	if err := app.CreateBackup(context.Background(), name); err != nil {
		copyFailed(app, kind, err)
		return "", err
	}
	// Readable by the app only, wherever the folder is mounted.
	_ = os.Chmod(filepath.Join(app.DataDir(), core.LocalBackupsDirName, name), 0o600)
	app.Store().Remove(copyFailureKey)
	app.Logger().Info("database copied", "name", name, "took", time.Since(start).String())

	fsys, err := app.NewBackupsFilesystem()
	if err == nil {
		defer fsys.Close()
		err = pruneCopies(fsys, kind)
	}
	if err != nil {
		app.Logger().Warn("old copies not removed", "err", err)
	}
	return name, nil
}

func copyFailed(app core.App, kind string, err error) {
	app.Store().Set(copyFailureKey, copyFailure{time.Now(), kind, diskReason(err)})
	log.Printf("COPY FAILED (%s): %v", kind, err)
	if app.IsBootstrapped() {
		app.Logger().Error("database copy failed", "kind", kind, "err", err)
	}
}

// listCopies returns the copies made here, newest first. Those made by hand in the
// PocketBase Admin are left alone.
func listCopies(fsys *filesystem.System) ([]copyInfo, error) {
	files, err := fsys.List(copyPrefix)
	if err != nil {
		return nil, err
	}
	var copies []copyInfo
	for _, f := range files {
		kind, _, _ := strings.Cut(strings.TrimPrefix(f.Key, copyPrefix), "_")
		if copyKeep[kind] == 0 || !strings.HasSuffix(f.Key, ".zip") {
			continue
		}
		copies = append(copies, copyInfo{f.Key, kind, f.ModTime, f.Size})
	}
	slices.SortFunc(copies, func(a, b copyInfo) int { return b.At.Compare(a.At) })
	return copies, nil
}

func pruneCopies(fsys *filesystem.System, kind string) error {
	copies, err := listCopies(fsys)
	if err != nil {
		return err
	}
	kept := 0
	for _, c := range copies {
		if c.Kind != kind {
			continue
		}
		if kept++; kept > copyKeep[kind] {
			if err := fsys.Delete(c.Name); err != nil {
				return err
			}
		}
	}
	// What a copy cut short by a crash or a full disk left behind.
	files, err := fsys.List(copyPrefix)
	if err != nil {
		return err
	}
	for _, f := range files {
		if strings.HasSuffix(f.Key, ".tmp") {
			if err := fsys.Delete(f.Key); err != nil {
				return err
			}
		}
	}
	return nil
}

func readCopyStatus(app core.App) (copyStatus, error) {
	var status copyStatus
	if failure, ok := app.Store().Get(copyFailureKey).(copyFailure); ok {
		status.Failure = &failure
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
		return c.Kind == copyDaily && now.Sub(c.At) < 24*time.Hour
	})
}

// copyBeforeMigrations copies the database when this version of the app, or of
// PocketBase, is about to change it. It runs before anything opens the database, as
// PocketBase applies its own migrations while it starts. A failure is told in the log
// and in Config but does not stop the start: each migration is all or nothing, and an
// app that does not open could not say what is wrong.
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
	log.Printf("copying the database before %d migration(s)", pending)
	if err := copyClosedDatabase(app.DataDir(), copyName(copyMigration, start)); err != nil {
		copyFailed(app, copyMigration, err)
		return
	}
	app.Store().Remove(copyFailureKey)
	log.Printf("database copied in %s", time.Since(start).Round(time.Millisecond))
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
func copyClosedDatabase(dataDir, name string) error {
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
	if err := pruneCopies(fsys, copyMigration); err != nil {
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
		// In the background: the app opens without waiting for it.
		go func() {
			if dailyCopyLate(app, time.Now()) {
				_, _ = createCopy(app, copyDaily)
			}
		}()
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
