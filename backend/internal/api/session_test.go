package api

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"testing/fstest"

	"github.com/pocketbase/pocketbase/apis"
	"github.com/pocketbase/pocketbase/core"
)

const (
	testEmail    = "owner@example.com"
	testPassword = "invented-password"
)

func superuser(t *testing.T, app core.App, email string) *core.Record {
	t.Helper()
	record, err := app.FindAuthRecordByEmail(core.CollectionNameSuperusers, email)
	if err != nil {
		t.Fatalf("superuser %s: %v", email, err)
	}
	return record
}

func save(t *testing.T, app core.App, record *core.Record) {
	t.Helper()
	if err := app.Save(record); err != nil {
		t.Fatal(err)
	}
}

func TestMasterUserKeepsSessionsAcrossRestarts(t *testing.T) {
	app := newTestApp(t)
	EnsureMasterUser(app, testEmail, testPassword)
	token, err := superuser(t, app, testEmail).NewAuthToken()
	if err != nil {
		t.Fatal(err)
	}
	EnsureMasterUser(app, testEmail, testPassword)
	if _, err := app.FindAuthRecordByToken(token, core.TokenTypeAuth); err != nil {
		t.Errorf("the session did not survive a restart: %v", err)
	}
}

// The first start with this rule finds the user the older ones had left.
func TestMasterUserKeepsSessionsOnUpgrade(t *testing.T) {
	app := newTestApp(t)
	EnsureMasterUser(app, testEmail, testPassword)
	token, _ := superuser(t, app, testEmail).NewAuthToken()
	if _, err := app.DB().Delete("_params", nil).Execute(); err != nil {
		t.Fatal(err)
	}
	EnsureMasterUser(app, testEmail, testPassword)
	if _, err := app.FindAuthRecordByToken(token, core.TokenTypeAuth); err != nil {
		t.Errorf("the session did not survive the upgrade: %v", err)
	}
}

func TestMasterUserKeepsWhatWasChangedInTheApp(t *testing.T) {
	app := newTestApp(t)
	EnsureMasterUser(app, testEmail, testPassword)
	record := superuser(t, app, testEmail)
	record.SetEmail("new@example.com")
	record.SetPassword("typed-in-config")
	save(t, app, record)

	EnsureMasterUser(app, testEmail, testPassword)
	if !superuser(t, app, "new@example.com").ValidatePassword("typed-in-config") {
		t.Error("the password changed in the app was undone")
	}
	if n, _ := app.CountRecords(core.CollectionNameSuperusers); n != 1 {
		t.Errorf("superusers = %d, want 1", n)
	}
}

func TestMasterUserNewValueRecoversTheLogin(t *testing.T) {
	app := newTestApp(t)
	EnsureMasterUser(app, testEmail, testPassword)
	record := superuser(t, app, testEmail)
	record.SetPassword("typed-and-forgotten")
	save(t, app, record)

	EnsureMasterUser(app, testEmail, "another-invented-one")
	if !superuser(t, app, testEmail).ValidatePassword("another-invented-one") {
		t.Error("a new value was not applied")
	}
	EnsureMasterUser(app, "", "")
	if !superuser(t, app, testEmail).ValidatePassword("another-invented-one") {
		t.Error("no value at all changed the login")
	}
}

// A backup file has neither the login nor the mark of the value applied, so replacing
// everything with one leaves both, and the session, as they were.
func TestOverwriteKeepsTheLogin(t *testing.T) {
	app := newTestApp(t)
	EnsureMasterUser(app, testEmail, testPassword)
	record := superuser(t, app, testEmail)
	record.SetPassword("typed-in-config")
	save(t, app, record)
	token, _ := record.NewAuthToken()

	mustImport(t, app, "overwrite", `{"platforms": [{"id": "platform0000001", "name": "Deel"}]}`)
	EnsureMasterUser(app, testEmail, testPassword)
	if _, err := app.FindAuthRecordByToken(token, core.TokenTypeAuth); err != nil {
		t.Errorf("the session did not survive: %v", err)
	}
	if !superuser(t, app, testEmail).ValidatePassword("typed-in-config") {
		t.Error("the password changed in the app was undone")
	}
}

// The same with the email changed in the app: the login left behind would go on working.
func TestMasterUserNewValueGoesToTheOnlyUser(t *testing.T) {
	app := newTestApp(t)
	EnsureMasterUser(app, testEmail, testPassword)
	record := superuser(t, app, testEmail)
	record.SetEmail("new@example.com")
	save(t, app, record)

	EnsureMasterUser(app, testEmail, "another-invented-one")
	if n, _ := app.CountRecords(core.CollectionNameSuperusers); n != 1 {
		t.Errorf("superusers = %d, want 1", n)
	}
	recovered := superuser(t, app, testEmail)
	if recovered.Id != record.Id || !recovered.ValidatePassword("another-invented-one") {
		t.Error("the new value was not applied to the user there was")
	}
}

func TestMasterUserAmongSeveral(t *testing.T) {
	app := newTestApp(t)
	EnsureMasterUser(app, testEmail, testPassword)
	other := core.NewRecord(superuser(t, app, testEmail).Collection())
	other.SetEmail("other@example.com")
	other.SetPassword("password-of-the-other")
	save(t, app, other)

	EnsureMasterUser(app, testEmail, "another-invented-one")
	if !superuser(t, app, testEmail).ValidatePassword("another-invented-one") {
		t.Error("the user of the environment did not take the new value")
	}
	if !superuser(t, app, "other@example.com").ValidatePassword("password-of-the-other") {
		t.Error("another user was changed")
	}
	EnsureMasterUser(app, "third@example.com", testPassword)
	if n, _ := app.CountRecords(core.CollectionNameSuperusers); n != 3 {
		t.Errorf("superusers = %d, want 3", n)
	}
}

// A password PocketBase refuses is not taken as applied.
func TestMasterUserRefusedPassword(t *testing.T) {
	app := newTestApp(t)
	EnsureMasterUser(app, testEmail, "short")
	if _, err := app.FindAuthRecordByEmail(core.CollectionNameSuperusers, testEmail); err == nil {
		t.Fatal("a password too short was accepted")
	}
	EnsureMasterUser(app, testEmail, testPassword)
	superuser(t, app, testEmail)
}

func TestDeadSessionIsRefused(t *testing.T) {
	app := newTestApp(t)
	EnsureMasterUser(app, testEmail, testPassword)
	record := superuser(t, app, testEmail)
	dead, _ := record.NewAuthToken()
	record.SetPassword("typed-in-config")
	save(t, app, record)
	alive, _ := record.NewAuthToken()

	router, err := apis.NewRouter(app)
	if err != nil {
		t.Fatal(err)
	}
	// As apis.Serve and main.go serve the admin and the app.
	page := fstest.MapFS{"index.html": {Data: []byte("page")}}
	router.GET("/_/{path...}", apis.Static(page, false))
	router.GET("/{path...}", apis.Static(page, true))
	event := &core.ServeEvent{App: app, Router: router}
	RefuseDeadSessions(event)
	mux, err := router.BuildMux()
	if err != nil {
		t.Fatal(err)
	}
	ask := func(method, path, body, token string) int {
		request := httptest.NewRequest(method, path, strings.NewReader(body))
		request.Header.Set("Content-Type", "application/json")
		if token != "" {
			request.Header.Set("Authorization", token)
		}
		answer := httptest.NewRecorder()
		mux.ServeHTTP(answer, request)
		return answer.Code
	}

	const list = "/api/collections/remittances/records"
	const login = "/api/collections/_superusers/auth-with-password"
	credentials := `{"identity":"` + testEmail + `","password":"typed-in-config"}`
	for _, c := range []struct {
		name, method, path, body, token string
		want                            int
	}{
		{"list", http.MethodGet, list, "", alive, http.StatusOK},
		{"list without a good token", http.MethodGet, list, "", dead, http.StatusUnauthorized},
		{"batch", http.MethodPost, "/api/batch", `{"requests":[{"method":"POST","url":"/api/collections/platforms/records","body":{"name":"Acme"}}]}`, alive, http.StatusOK},
		{"batch without a good token", http.MethodPost, "/api/batch", `{"requests":[]}`, dead, http.StatusUnauthorized},
		{"one record without a good token", http.MethodGet, list + "/abc", "", "Bearer " + dead, http.StatusUnauthorized},
		{"list behind the password of a proxy", http.MethodGet, list, "", "Basic b3duZXI6eA==", http.StatusOK},
		{"login with an old token", http.MethodPost, login, credentials, dead, http.StatusOK},
		{"login methods with an old token", http.MethodGet, "/api/collections/_superusers/auth-methods", "", dead, http.StatusOK},
		{"a collection called records", http.MethodGet, "/api/collections/records", "", alive, http.StatusNotFound},
		{"health with an old token", http.MethodGet, "/api/health", "", dead, http.StatusOK},
		{"admin with an old token", http.MethodGet, "/_/", "", dead, http.StatusOK},
		{"page with an old token", http.MethodGet, "/pj/records", "", dead, http.StatusOK},
	} {
		if got := ask(c.method, c.path, c.body, c.token); got != c.want {
			t.Errorf("%s = %d, want %d", c.name, got, c.want)
		}
	}
}

func TestWantsRecords(t *testing.T) {
	for path, want := range map[string]bool{
		"/api/batch":                                      true,
		"/api/collections/imports/records":                true,
		"/api/collections/imports/records/abc":            true,
		"/api/collections/records":                        false,
		"/api/collections/imports/records-old":            false,
		"/api/collections/_superusers/auth-with-password": false,
		"/api/files/imports/records/a.pdf":                false,
		"/api/batches":                                    false,
	} {
		if got := wantsRecords(path); got != want {
			t.Errorf("wantsRecords(%s) = %v", path, got)
		}
	}
}
