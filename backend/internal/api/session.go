package api

import (
	"crypto/sha256"
	"log"
	"strings"

	"github.com/pocketbase/dbx"
	"github.com/pocketbase/pocketbase/core"
	"github.com/pocketbase/pocketbase/tools/types"
	"golang.org/x/crypto/bcrypt"
)

// Row of PocketBase's own `_params` table with the hash of the master login last
// applied. Kept there so that it is neither exported nor replaced by a backup import.
const masterParam = "earnport_master"

// EnsureMasterUser applies the master login of the environment once per value: when it
// is not the one last applied. A restart with the same value changes nothing, so
// sessions stay (setting a password, even the same one, signs everybody out) and an
// email or password changed in the app is not undone. A new value is the way back in
// after a lost password: it goes to the only superuser there is, whatever its email is
// now, and with several to the one of that email, created if there is none.
func EnsureMasterUser(app core.App, email, password string) {
	email = strings.TrimSpace(email)
	if email == "" || password == "" {
		return
	}
	if err := ensureMasterUser(app, email, password); err != nil {
		log.Printf("master user: %v", err)
	}
}

func ensureMasterUser(app core.App, email, password string) error {
	// bcrypt reads only 72 bytes, so it gets a digest.
	digest := sha256.Sum256([]byte(email + "\x00" + password))
	var applied string
	// Nothing stored reads as empty, which matches nothing.
	_ = app.DB().Select("value").From("_params").Where(dbx.HashExp{"id": masterParam}).Row(&applied)
	superusers, err := app.FindAllRecords(core.CollectionNameSuperusers,
		dbx.Not(dbx.HashExp{"email": core.DefaultInstallerEmail}))
	if err != nil {
		return err
	}
	if len(superusers) > 0 && bcrypt.CompareHashAndPassword([]byte(strings.Trim(applied, `"`)), digest[:]) == nil {
		return nil
	}

	hash, err := bcrypt.GenerateFromPassword(digest[:], bcrypt.DefaultCost)
	if err != nil {
		return err
	}
	return app.RunInTransaction(func(tx core.App) error {
		var record *core.Record
		if len(superusers) == 1 {
			record = superusers[0]
		} else if record, _ = tx.FindAuthRecordByEmail(core.CollectionNameSuperusers, email); record == nil {
			collection, err := tx.FindCollectionByNameOrId(core.CollectionNameSuperusers)
			if err != nil {
				return err
			}
			record = core.NewRecord(collection)
		}
		if record.Email() != email || !record.ValidatePassword(password) {
			record.SetEmail(email)
			record.SetPassword(password)
			if err := tx.Save(record); err != nil {
				return err
			}
			log.Printf("master user applied: %s", email)
		}
		now := types.NowDateTime()
		_, err = tx.DB().NewQuery(`INSERT INTO _params (id, value, created, updated) VALUES ({:id}, {:value}, {:now}, {:now})
			ON CONFLICT (id) DO UPDATE SET value = excluded.value, updated = excluded.updated`).
			Bind(dbx.Params{"id": masterParam, "value": `"` + string(hash) + `"`, "now": now}).Execute()
		return err
	})
}

// RefuseDeadSessions answers 401 to a request for records whose token is no longer
// good. PocketBase takes it as a visitor and, by the rules, answers a list with an
// empty 200, which looks like there is no data. Logging in is left alone, as it may
// carry the old token, and so is a header that is not a token, as the Basic one of a proxy.
func RefuseDeadSessions(se *core.ServeEvent) {
	se.Router.BindFunc(func(e *core.RequestEvent) error {
		if e.Auth == nil && carriesToken(e.Request.Header.Get("Authorization")) && wantsRecords(e.Request.URL.Path) {
			return e.UnauthorizedError("The session is no longer valid.", nil)
		}
		return e.Next()
	})
}

// As PocketBase reads it: the token alone or after "Bearer".
func carriesToken(header string) bool {
	if len(header) > 7 && strings.EqualFold(header[:7], "Bearer ") {
		header = header[7:]
	}
	return header != "" && !strings.Contains(header, " ")
}

// /api/batch, /api/collections/NAME/records and /api/collections/NAME/records/ID.
func wantsRecords(path string) bool {
	if path == "/api/batch" {
		return true
	}
	rest, found := strings.CutPrefix(path, "/api/collections/")
	parts := strings.Split(rest, "/")
	return found && (len(parts) == 2 || len(parts) == 3) && parts[1] == "records"
}
