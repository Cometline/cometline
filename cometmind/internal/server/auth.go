package server

import (
	"errors"
	"net/http"
	"strings"

	"github.com/Cometline/cometline/cometmind/internal/clientauth"
	"github.com/gin-gonic/gin"
)

// ErrUnauthenticated means a request carries no valid client credential.
var ErrUnauthenticated = errors.New("a valid client token is required")

// Principal is the authenticated caller of a request.
type Principal struct {
	// Subject names the client.
	Subject string
}

// Authenticator identifies the caller of a request. It is the one place
// that decides who a client is; which routes need one is decided in
// requiresClient.
type Authenticator interface {
	// Authenticate returns ErrUnauthenticated for a missing or bad credential.
	Authenticate(r *http.Request) (Principal, error)
}

// BearerToken accepts one shared token in the Authorization header.
type BearerToken struct{ Token clientauth.Token }

func (b BearerToken) Authenticate(r *http.Request) (Principal, error) {
	scheme, token, ok := strings.Cut(r.Header.Get("Authorization"), " ")
	if !ok || !strings.EqualFold(scheme, "Bearer") || !b.Token.Matches(strings.TrimSpace(token)) {
		return Principal{}, ErrUnauthenticated
	}
	return Principal{Subject: "local"}, nil
}

const principalKey = "cometmind.principal"

// PrincipalFrom returns the caller of an authenticated request.
func PrincipalFrom(c *gin.Context) (Principal, bool) {
	v, ok := c.Get(principalKey)
	p, _ := v.(Principal)
	return p, ok
}

// clientRoutes change runtime configuration, spend stored credentials, or
// start configured processes. Keys are "METHOD route" in Gin's form.
var clientRoutes = map[string]bool{
	"PUT /api/v1/memories/settings":                           true,
	"POST /api/v1/memories/reembed-preview":                   true,
	"POST /api/v1/memories/reembed-jobs":                      true,
	"POST /api/v1/memories/reembed-jobs/current/cancellation": true,
	"PUT /api/v1/jobs/settings":                               true,
	"POST /api/v1/storage/backup/runs":                        true,
	"POST /api/v1/providers/model-lookups":                    true,
}

// clientTrees protect every write below a prefix, so a new route there is
// covered without being listed.
var clientTrees = []string{"/api/v1/personas", "/api/v1/settings", "/api/v1/gateways", "/api/v1/mcp", "/api/v1/ollama"}

// clientOnlyTrees protect reads too, because they reveal sign-in codes.
var clientOnlyTrees = []string{"/api/v1/provider-auth"}

func requiresClient(method, route string) bool {
	if clientRoutes[method+" "+route] {
		return true
	}
	for _, tree := range clientOnlyTrees {
		if route == tree || strings.HasPrefix(route, tree+"/") {
			return true
		}
	}
	if method == http.MethodGet || method == http.MethodHead || method == http.MethodOptions {
		return false
	}
	for _, tree := range clientTrees {
		if route == tree || strings.HasPrefix(route, tree+"/") {
			return true
		}
	}
	return false
}

// requireClient rejects unauthenticated calls to protected routes. Without
// an Authenticator every such call fails.
func requireClient(auth Authenticator) gin.HandlerFunc {
	return func(c *gin.Context) {
		if !requiresClient(c.Request.Method, c.FullPath()) {
			c.Next()
			return
		}
		if rejectForeignOrigin(c) {
			c.Abort()
			return
		}
		err := ErrUnauthenticated
		var p Principal
		if auth != nil {
			p, err = auth.Authenticate(c.Request)
		}
		if err != nil {
			c.Header("WWW-Authenticate", "Bearer")
			writeError(c, http.StatusUnauthorized, "unauthenticated", ErrUnauthenticated.Error())
			c.Abort()
			return
		}
		c.Set(principalKey, p)
		c.Next()
	}
}
