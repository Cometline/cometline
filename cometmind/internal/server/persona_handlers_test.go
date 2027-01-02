package server

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"testing"

	"github.com/Cometline/cometline/cometmind/internal/config"
	"github.com/Cometline/cometline/cometmind/internal/contract"
	"github.com/Cometline/cometline/cometmind/internal/persona"
	"github.com/Cometline/cometline/cometmind/internal/session"
	"github.com/Cometline/cometline/cometmind/internal/sqlite"
)

type apiClient struct {
	t      *testing.T
	engine http.Handler
}

// call sends a request, checks the status, and validates the body against schema.
func (c apiClient) call(method, path, body string, status int, schema string) string {
	c.t.Helper()
	req := httptest.NewRequest(method, "/api/v1"+path, strings.NewReader(body))
	req.Header.Set("Content-Type", "application/json")
	rec := httptest.NewRecorder()
	c.engine.ServeHTTP(rec, req)
	if rec.Code != status {
		c.t.Fatalf("%s %s = %d %s, want %d", method, path, rec.Code, rec.Body, status)
	}
	if status >= 400 {
		schema = "ErrorResponse"
	}
	if schema != "" {
		doc, err := contract.OpenAPI()
		if err != nil {
			c.t.Fatal(err)
		}
		var v any
		if err := json.Unmarshal(rec.Body.Bytes(), &v); err != nil {
			c.t.Fatal(err)
		}
		if err := doc.Components.Schemas[schema].Value.VisitJSON(v); err != nil {
			c.t.Fatalf("%s %s does not match %s: %v\n%s", method, path, schema, err, rec.Body)
		}
	}
	return rec.Body.String()
}

func TestPersonaAPI(t *testing.T) {
	conn, err := sqlite.Open(context.Background(), filepath.Join(t.TempDir(), "t.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer conn.Close()
	svc := persona.New(persona.NewSQLiteStore(conn))
	engine, err := newTestServer(conn, Deps{Config: &config.Config{}, Sessions: session.New(conn), Personas: svc}, nil)
	if err != nil {
		t.Fatal(err)
	}
	c := apiClient{t, engine}

	c.call("GET", "/personas", "", 200, "PersonaRoster")
	c.call("POST", "/personas", `{"name":"Nova","soul":"one","job":"j","avatar_data_url":"data:image/png;base64,YQ=="}`, 200, "Persona")
	c.call("POST", "/personas", `{"name":"","soul":"one"}`, 400, "")
	c.call("POST", "/personas", `{"name":"x","soul":"one","bogus":1}`, 400, "")
	c.call("POST", "/personas", `{"id":"nova","name":"Nova","soul":"two","job":"k","expected_job":"old"}`, 409, "")
	c.call("GET", "/personas/nova/soul", "", 200, "PersonaSoul")
	c.call("GET", "/personas/nova/avatar", "", 200, "PersonaAvatar")
	c.call("GET", "/personas/orb/avatar", "", 404, "")
	c.call("POST", "/personas/souma/installation", "", 200, "Persona")
	c.call("POST", "/personas/souma/installation", "", 409, "")

	body := c.call("PATCH", "/personas/nova/preferences", `{"changes":{"default_model":{"provider_id":"p","model_id":"m"},"glow":{"preset_id":"custom","glow_color":"#000000","ring_color":"#ffffff","custom_preset":{"glow_color":"#000000","ring_color":"#ffffff"}},"discord":{"enabled":true,"bot_token":"hunter2","allowed_users":["u"]}},"expected":{"default_model":null}}`, 200, "PersonaRoster")
	if strings.Contains(body, "hunter2") || strings.Contains(c.call("GET", "/personas", "", 200, "PersonaRoster"), "hunter2") {
		t.Fatal("bot token leaked")
	}
	c.call("PATCH", "/personas/nova/preferences", `{"changes":{"glow":null},"expected":{"glow":null}}`, 409, "")

	if _, err := svc.Propose(t.Context(), "nova", "two", "why"); err != nil {
		t.Fatal(err)
	}
	c.call("GET", "/soul-reviews", "", 200, "SoulReviewList")
	c.call("POST", "/personas/nova/soul-proposal/approval", "", 200, "Persona")
	c.call("POST", "/personas/nova/soul-proposal/approval", "", 404, "")
	var list struct {
		Reviews []persona.Review `json:"reviews"`
	}
	if err := json.Unmarshal([]byte(c.call("GET", "/soul-reviews", "", 200, "SoulReviewList")), &list); err != nil {
		t.Fatal(err)
	}
	c.call("POST", "/personas/nova/soul-history/"+list.Reviews[0].History[0].ID+"/restores", "", 200, "Persona")
	c.call("DELETE", "/personas/nova/soul-proposal", "", 204, "")
	c.call("POST", "/personas/orb/resets", "", 204, "")
	c.call("DELETE", "/personas/orb", "", 400, "")
	c.call("DELETE", "/personas/nova", "", 204, "")
}
