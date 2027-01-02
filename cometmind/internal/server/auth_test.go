package server

import (
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"regexp"
	"strings"
	"testing"

	"github.com/Cometline/cometline/cometmind/internal/clientauth"
	"github.com/Cometline/cometline/cometmind/internal/config"
	"github.com/Cometline/cometline/cometmind/internal/contract"
	"github.com/Cometline/cometline/cometmind/internal/session"
	"github.com/Cometline/cometline/cometmind/internal/sqlite"
	"github.com/gin-gonic/gin"
)

type trustAll struct{}

func (trustAll) Authenticate(*http.Request) (Principal, error) {
	return Principal{Subject: "test"}, nil
}

func authEngine(t *testing.T, auth Authenticator) *gin.Engine {
	t.Helper()
	conn, err := sqlite.Open(t.Context(), filepath.Join(t.TempDir(), "t.db"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = conn.Close() })
	engine, err := newTestServer(conn, Deps{Config: &config.Config{}, Sessions: session.New(conn), Auth: auth}, nil)
	if err != nil {
		t.Fatal(err)
	}
	return engine
}

func status(engine http.Handler, method, path, header string) int {
	req := httptest.NewRequest(method, path, strings.NewReader(`{}`))
	req.Header.Set("Content-Type", "application/json")
	if header != "" {
		req.Header.Set("Authorization", header)
	}
	rec := httptest.NewRecorder()
	engine.ServeHTTP(rec, req)
	return rec.Code
}

func TestProtectedRoutesRequireClientToken(t *testing.T) {
	secret := strings.Repeat("t", 40)
	token, _ := clientauth.Parse(secret)
	engine := authEngine(t, BearerToken{Token: token})
	param := regexp.MustCompile(`:[^/]+`)
	seen := map[string]bool{}
	protected := 0
	for _, r := range engine.Routes() {
		seen[r.Method+" "+r.Path] = true
		if !requiresClient(r.Method, r.Path) {
			continue
		}
		protected++
		path := param.ReplaceAllString(r.Path, "x")
		for _, header := range []string{"", "Bearer wrong", "Basic " + secret, secret} {
			if got := status(engine, r.Method, path, header); got != http.StatusUnauthorized {
				t.Errorf("%s %s with %q = %d", r.Method, r.Path, header, got)
			}
		}
	}
	for route := range clientRoutes {
		if !seen[route] {
			t.Errorf("%s is not a route", route)
		}
	}
	if protected < len(clientRoutes)+10 {
		t.Errorf("only %d protected routes", protected)
	}
	if got := status(engine, "GET", "/api/v1/personas", ""); got != 200 {
		t.Errorf("read = %d", got)
	}
	if got := status(engine, "POST", "/api/v1/personas/souma/installation", "Bearer "+secret); got != 200 {
		t.Errorf("authenticated write = %d", got)
	}
}

func TestMissingAuthenticatorFailsClosed(t *testing.T) {
	r := gin.New()
	r.Use(requireClient(nil))
	r.PATCH("/api/v1/settings", func(c *gin.Context) { c.Status(200) })
	if got := status(r, "PATCH", "/api/v1/settings", "Bearer x"); got != http.StatusUnauthorized {
		t.Errorf("status = %d", got)
	}
}

func TestOpenAPIMarksProtectedRoutes(t *testing.T) {
	doc, err := contract.OpenAPI()
	if err != nil {
		t.Fatal(err)
	}
	param := regexp.MustCompile(`\{([^}]+)\}`)
	for path, item := range doc.Paths.Map() {
		route := param.ReplaceAllString(path, ":$1")
		for method, op := range item.Operations() {
			marked := op.Security != nil && len(*op.Security) > 0
			if marked != requiresClient(method, route) {
				t.Errorf("%s %s: security in openapi.yaml = %v", method, path, marked)
			}
		}
	}
}
