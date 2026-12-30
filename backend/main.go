package main

import (
	"log"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	_ "time/tzdata" // without a zone database Go answers in UTC, with no error

	"github.com/pocketbase/pocketbase"
	"github.com/pocketbase/pocketbase/apis"
	"github.com/pocketbase/pocketbase/core"
	"github.com/pocketbase/pocketbase/plugins/migratecmd"
	"github.com/pocketbase/pocketbase/tools/hook"

	"earnport/backend/internal/api"

	// auto-register Go migrations (collections + seed data)
	_ "earnport/backend/migrations"
)

func main() {
	app := pocketbase.New()

	isGoRun := strings.HasPrefix(os.Args[0], os.TempDir())

	migratecmd.MustRegister(app, app.RootCmd, migratecmd.Config{
		// migrations are authored in Go under ./migrations
		Automigrate: isGoRun,
	})

	// custom business endpoints (tax computation, etc.)
	api.Register(app)

	// Startup bootstrap, once the DB and migrations are ready (OnServe runs
	// after bootstrap): the optional master superuser (EARNPORT_MASTER_EMAIL +
	// EARNPORT_MASTER_PASSWORD) so a fresh deploy can log in without the pbinstall step,
	// and a default settings record so /api/tax/* works before any import.
	app.OnServe().BindFunc(func(e *core.ServeEvent) error {
		ensureMasterUser(app)
		if err := api.EnsureSettings(app); err != nil {
			log.Printf("settings: %v", err)
		}
		return e.Next()
	})

	// Serve the built SPA (frontend) from ./pb_public with index.html fallback.
	app.OnServe().Bind(&hook.Handler[*core.ServeEvent]{
		Func: func(e *core.ServeEvent) error {
			if !e.Router.HasRoute(http.MethodGet, "/{path...}") {
				e.Router.GET("/{path...}", apis.Static(os.DirFS(publicDir()), true))
			}
			return e.Next()
		},
		Priority: 999,
	})

	if err := app.Start(); err != nil {
		log.Fatal(err)
	}
}

func publicDir() string {
	if strings.HasPrefix(os.Args[0], os.TempDir()) {
		return "./pb_public"
	}
	return filepath.Join(filepath.Dir(os.Args[0]), "pb_public")
}

func envWithLegacy(primary, legacy string) string {
	if value := os.Getenv(primary); value != "" {
		return value
	}
	return os.Getenv(legacy)
}

// ensureMasterUser upserts a superuser from EARNPORT_MASTER_EMAIL/EARNPORT_MASTER_PASSWORD when
// both are set, keeping the password in sync on every startup. A no-op when
// the vars are absent.
func ensureMasterUser(app core.App) {
	email := strings.TrimSpace(envWithLegacy("EARNPORT_MASTER_EMAIL", "FABE_MASTER_EMAIL"))
	password := envWithLegacy("EARNPORT_MASTER_PASSWORD", "FABE_MASTER_PASSWORD")
	if email == "" || password == "" {
		return
	}

	superusers, err := app.FindCollectionByNameOrId(core.CollectionNameSuperusers)
	if err != nil {
		log.Printf("master user: %v", err)
		return
	}

	record, err := app.FindAuthRecordByEmail(superusers, email)
	if err != nil {
		record = core.NewRecord(superusers)
	}
	record.SetEmail(email)
	record.SetPassword(password)
	if err := app.Save(record); err != nil {
		log.Printf("master user: %v", err)
		return
	}
	log.Printf("master user ready: %s", email)
}
