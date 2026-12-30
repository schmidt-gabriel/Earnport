package api

import (
	"archive/zip"
	"errors"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/pocketbase/dbx"
	"github.com/pocketbase/pocketbase/core"
)

func TestDailyCopyKeepsTheLatest(t *testing.T) {
	app := newTestApp(t)
	now := time.Now()
	if !dailyCopyLate(app, now) {
		t.Error("without a copy it is late")
	}
	dir := filepath.Join(app.DataDir(), "backups")
	if err := os.MkdirAll(dir, 0o700); err != nil {
		t.Fatal(err)
	}
	old := func(name string, days int) string {
		path := filepath.Join(dir, name)
		if err := os.WriteFile(path, []byte("zip"), 0o600); err != nil {
			t.Fatal(err)
		}
		// As after an rsync or a move, the time of the file says nothing: newest first.
		at := now.AddDate(0, 0, days-60)
		if err := os.Chtimes(path, at, at); err != nil {
			t.Fatal(err)
		}
		return name
	}
	for d := 2; d < 12; d++ {
		old(copyName(copyDaily, now.AddDate(0, 0, -d), ""), d)
	}
	overwrite := old(copyName(copyImport, now.AddDate(0, 0, -29), ""), 30)
	byHand := old("earnport_daily_mine.zip", 40)
	cut := old(copyName(copyDaily, now, "")+".18a.tmp", 1)
	if !dailyCopyLate(app, now) {
		t.Error("the last one is two days old")
	}

	name, err := createCopy(app, copyDaily)
	if err != nil {
		t.Fatal(err)
	}
	files, err := os.ReadDir(dir)
	if err != nil {
		t.Fatal(err)
	}
	var names []string
	for _, f := range files {
		if !strings.HasSuffix(f.Name(), ".attrs") { // PocketBase's note of the file's type
			names = append(names, f.Name())
		}
	}
	if len(names) != 7+2 || !slices.Contains(names, name) || !slices.Contains(names, overwrite) || !slices.Contains(names, byHand) || slices.Contains(names, cut) {
		t.Errorf("files = %v", names)
	}
	if info, _ := os.Stat(filepath.Join(dir, name)); info.Mode().Perm() != 0o600 {
		t.Errorf("mode = %v", info.Mode())
	}
	status, err := readCopyStatus(app)
	if err != nil {
		t.Fatal(err)
	}
	if status.Last == nil || status.Last.Name != name || status.Last.Kind != copyDaily || status.Count != 8 || len(status.Failures) != 0 {
		t.Errorf("status = %+v", status)
	}
	if dailyCopyLate(app, now) || !dailyCopyLate(app, now.Add(25*time.Hour)) {
		t.Error("a copy lasts a day")
	}
}

func TestCopyBeforeMigrations(t *testing.T) {
	app := core.NewBaseApp(core.BaseAppConfig{DataDir: t.TempDir()})
	dir := filepath.Join(app.DataDir(), "backups")
	copies := func() []os.DirEntry { files, _ := os.ReadDir(dir); return files }

	copyBeforeMigrations(app) // fresh install
	if err := app.Bootstrap(); err != nil {
		t.Fatal(err)
	}
	if err := app.RunAllMigrations(); err != nil {
		t.Fatal(err)
	}
	reopen := func(change func()) {
		t.Helper()
		if err := app.Bootstrap(); err != nil {
			t.Fatal(err)
		}
		change()
		if err := app.ResetBootstrapState(); err != nil {
			t.Fatal(err)
		}
	}
	reopen(func() {})
	copyBeforeMigrations(app) // up to date
	if got := copies(); len(got) != 0 {
		t.Fatalf("copies = %v, want none", got)
	}

	reopen(func() {
		if _, err := app.DB().Delete(core.DefaultMigrationsTable, dbx.HashExp{"file": "1752150000_pending_notice.go"}).Execute(); err != nil {
			t.Fatal(err)
		}
	})
	copyBeforeMigrations(app)
	got := copies()
	if len(got) != 1 {
		t.Fatalf("copies = %v, want 1", got)
	}
	z, err := zip.OpenReader(filepath.Join(dir, got[0].Name()))
	if err != nil {
		t.Fatal(err)
	}
	defer z.Close()
	if !slices.ContainsFunc(z.File, func(f *zip.File) bool { return f.Name == "data.db" && f.UncompressedSize64 > 0 }) {
		t.Error("the copy has no database")
	}

	// A copy that fails is told and does not stop the start.
	if err := os.RemoveAll(dir); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(dir, nil, 0o600); err != nil {
		t.Fatal(err)
	}
	copyBeforeMigrations(app)
	if err := app.Bootstrap(); err != nil {
		t.Fatal(err)
	}
	defer app.ResetBootstrapState()
	failed := func() []string {
		status, _ := readCopyStatus(app)
		var kinds []string
		for _, f := range status.Failures {
			kinds = append(kinds, f.Kind)
		}
		return kinds
	}
	if got := failed(); !slices.Equal(got, []string{copyMigration}) {
		t.Errorf("failures = %v", got)
	}
	// Neither a failed daily copy nor a good one takes its place.
	if _, err := createCopy(app, copyDaily); err == nil {
		t.Fatal("copied into a file")
	}
	if got := failed(); !slices.Equal(got, []string{copyMigration, copyDaily}) {
		t.Errorf("failures = %v", got)
	}
	if err := os.Remove(dir); err != nil {
		t.Fatal(err)
	}
	if _, err := createCopy(app, copyDaily); err != nil {
		t.Fatal(err)
	}
	if got := failed(); !slices.Equal(got, []string{copyMigration}) {
		t.Errorf("failures = %v", got)
	}
}

func TestStaleCopies(t *testing.T) {
	now := time.Now()
	r := retention{min: 3, days: 30, bytes: 100}
	for name, tc := range map[string]struct {
		days []int // of age, newest first
		size int64
		want []int // the ones to drop
	}{
		"few":                      {[]int{40, 50, 60}, 1000, nil},
		"recent ones all stay":     {[]int{0, 0, 0, 0, 0, 0, 1}, 10, nil},
		"old ones go":              {[]int{1, 2, 3, 29, 31, 40}, 10, []int{31, 40}},
		"the original goes last":   {[]int{0, 1, 2, 3, 4, 5}, 25, []int{4, 3}},
		"and only what is needed":  {[]int{0, 1, 2, 3, 4, 5}, 20, []int{4}},
		"the minimum beats a disk": {[]int{0, 1, 2, 3, 4}, 50, []int{3, 4}},
	} {
		t.Run(name, func(t *testing.T) {
			var copies []copyInfo
			for _, d := range tc.days {
				copies = append(copies, copyInfo{At: now.AddDate(0, 0, -d), Size: tc.size})
			}
			var got []int
			for _, c := range staleCopies(copies, r, now) {
				got = append(got, int(now.Sub(c.At).Hours()/24))
			}
			if !slices.Equal(got, tc.want) {
				t.Errorf("dropped %v, want %v", got, tc.want)
			}
		})
	}
}

func TestCopyNames(t *testing.T) {
	at := time.Date(2026, 12, 30, 5, 0, 0, 7_000_000, time.Local)
	for _, kind := range []string{copyDaily, copyImport, copyMigration} {
		sum := ""
		if kind == copyMigration {
			sum = "0123456789ab"
		}
		info, got, ok := parseCopyName(copyName(kind, at, sum))
		if !ok || info.Kind != kind || !info.At.Equal(at) || got != sum {
			t.Errorf("%s: %+v, %q, %v", kind, info, got, ok)
		}
	}
	for _, name := range []string{
		"earnport_daily_mine.zip", "earnport_daily_20261230_050000.zip", "earnport_daily_20261230_050000_007.zip.attrs",
		"earnport_daily_20261399_050000_007.zip", "earnport_weekly_20261230_050000_007.zip", "my_earnport_daily_20261230_050000_007.zip",
		"earnport_migration_20261230_050000_007.zip",
	} {
		if _, _, ok := parseCopyName(name); ok {
			t.Errorf("%s was taken as one of ours", name)
		}
	}
}

// A migration that fails makes the app start over and over.
func TestRestartLoopCopiesOnce(t *testing.T) {
	app := core.NewBaseApp(core.BaseAppConfig{DataDir: t.TempDir()})
	if err := app.Bootstrap(); err != nil {
		t.Fatal(err)
	}
	if err := app.RunAllMigrations(); err != nil {
		t.Fatal(err)
	}
	close := func() {
		t.Helper()
		if err := app.ResetBootstrapState(); err != nil {
			t.Fatal(err)
		}
	}
	close()
	before := core.AppMigrations
	defer func() { core.AppMigrations = before }()
	core.AppMigrations.Register(func(tx core.App) error {
		if _, err := tx.DB().NewQuery("CREATE TABLE half_done (a TEXT)").Execute(); err != nil {
			return err
		}
		return errors.New("fails")
	}, nil, "9999999999_fails.go")
	count := func() int {
		files, _ := filepath.Glob(filepath.Join(app.DataDir(), "backups", "*.zip"))
		return len(files)
	}
	start := func() {
		t.Helper()
		copyBeforeMigrations(app)
		if err := app.Bootstrap(); err != nil {
			t.Fatal(err)
		}
		if err := app.RunAllMigrations(); err == nil {
			t.Fatal("the migration did not fail")
		}
	}
	for range 4 {
		start()
		close()
	}
	if got := count(); got != 1 {
		t.Errorf("%d copies, want 1", got)
	}

	// Back on the older version, used for a while and updated again.
	if err := app.Bootstrap(); err != nil {
		t.Fatal(err)
	}
	if err := EnsureSettings(app); err != nil {
		t.Fatal(err)
	}
	close()
	start()
	close()
	if got := count(); got != 2 {
		t.Errorf("%d copies after using the app, want 2", got)
	}
}
