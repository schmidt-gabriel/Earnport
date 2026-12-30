package api

import (
	"archive/zip"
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
		at := now.AddDate(0, 0, -days)
		if err := os.Chtimes(path, at, at); err != nil {
			t.Fatal(err)
		}
		return name
	}
	for d := 2; d < 12; d++ {
		old(copyName(copyDaily, now.AddDate(0, 0, -d)), d)
	}
	overwrite := old(copyName(copyOverwrite, now.AddDate(0, 0, -30)), 30)
	byHand := old("by_hand.zip", 40)
	cut := old(copyName(copyDaily, now)+".18a.tmp", 1)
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
	if status.Last == nil || status.Last.Name != name || status.Last.Kind != copyDaily || status.Count != 8 || status.Failure != nil {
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
	failure, _ := app.Store().Get(copyFailureKey).(copyFailure)
	if failure.Kind != copyMigration || failure.Reason == "" {
		t.Errorf("failure = %+v", failure)
	}
}
