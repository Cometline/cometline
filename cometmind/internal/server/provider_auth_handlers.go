package server

import (
	"errors"
	"net/http"

	"github.com/Cometline/cometline/cometmind/internal/providerauth"
	"github.com/gin-gonic/gin"
)

func (a *App) providerAuthCall(c *gin.Context, fn func(m *providerauth.Manager, provider, flowID string) (any, error)) {
	if a.providerAuth == nil {
		writeError(c, http.StatusServiceUnavailable, "provider_auth_unavailable", "provider sign-in is unavailable")
		return
	}
	c.Header("Cache-Control", "no-store")
	out, err := fn(a.providerAuth, c.Param("provider"), c.Param("flowId"))
	switch {
	case err == nil:
		c.JSON(http.StatusOK, out)
	case errors.Is(err, providerauth.ErrInvalid):
		writeError(c, http.StatusBadRequest, "bad_request", err.Error())
	case errors.Is(err, providerauth.ErrNotFound):
		writeError(c, http.StatusNotFound, "provider_auth_not_found", err.Error())
	case errors.Is(err, providerauth.ErrConflict):
		writeError(c, http.StatusConflict, "provider_auth_conflict", err.Error())
	case errors.Is(err, providerauth.ErrUpstream):
		writeError(c, http.StatusBadGateway, "provider_auth_failed", err.Error())
	default:
		writeError(c, http.StatusInternalServerError, "internal_error", err.Error())
	}
}

func (a *App) handleProviderAuthStatus(c *gin.Context) {
	a.providerAuthCall(c, func(m *providerauth.Manager, p, _ string) (any, error) { return m.Status(p) })
}

func (a *App) handleStartProviderAuth(c *gin.Context) {
	var req struct {
		Method string `json:"method"`
	}
	if !bindStrict(c, &req) {
		return
	}
	a.providerAuthCall(c, func(m *providerauth.Manager, p, _ string) (any, error) {
		return m.Start(c.Request.Context(), p, req.Method)
	})
}

func (a *App) handleGetProviderAuth(c *gin.Context) {
	a.providerAuthCall(c, func(m *providerauth.Manager, p, id string) (any, error) { return m.Get(p, id) })
}

func (a *App) handleCancelProviderAuth(c *gin.Context) {
	a.providerAuthCall(c, func(m *providerauth.Manager, p, id string) (any, error) { return m.Cancel(p, id) })
}

func (a *App) handleSubmitProviderAuth(c *gin.Context) {
	var req struct {
		RedirectURL string `json:"redirect_url"`
	}
	if !bindStrict(c, &req) {
		return
	}
	a.providerAuthCall(c, func(m *providerauth.Manager, p, id string) (any, error) {
		return m.SubmitRedirect(p, id, req.RedirectURL)
	})
}
