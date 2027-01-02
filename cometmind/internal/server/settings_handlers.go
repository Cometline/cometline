package server

import (
	"errors"
	"net/http"
	"strings"

	"github.com/Cometline/cometline/cometmind/internal/config"
	"github.com/Cometline/cometline/cometmind/internal/discovery"
	"github.com/Cometline/cometline/cometmind/internal/gatewaysup"
	"github.com/Cometline/cometline/cometmind/internal/runtimesettings"
	"github.com/Cometline/cometline/cometmind/internal/settingsapply"
	"github.com/gin-gonic/gin"
)

// Gateways reports the gateways this process supervises.
type Gateways interface {
	Status() []gatewaysup.Status
}

// rejectForeignOrigin keeps web pages on other origins from changing
// settings or spending credentials. CORS alone does not stop simple requests.
func rejectForeignOrigin(c *gin.Context) bool {
	if isAllowedLocalOrigin(c.GetHeader("Origin")) {
		return false
	}
	writeError(c, http.StatusForbidden, "forbidden", "origin is not allowed")
	return true
}

func (a *App) settingsCall(c *gin.Context, fn func(s *runtimesettings.Service) (any, error)) {
	if rejectForeignOrigin(c) {
		return
	}
	if a.settings == nil {
		writeError(c, http.StatusServiceUnavailable, "settings_unavailable", "settings are unavailable")
		return
	}
	out, err := fn(a.settings)
	switch {
	case err == nil:
		c.JSON(http.StatusOK, out)
	case errors.Is(err, runtimesettings.ErrInvalid):
		writeError(c, http.StatusBadRequest, "bad_request", err.Error())
	case errors.Is(err, runtimesettings.ErrConflict):
		writeError(c, http.StatusConflict, "settings_conflict", err.Error())
	case errors.Is(err, runtimesettings.ErrNoCursorConfig):
		writeError(c, http.StatusNotFound, "not_found", "Cursor MCP config not found at ~/.cursor/mcp.json")
	default:
		writeError(c, http.StatusInternalServerError, "internal_error", err.Error())
	}
}

func (a *App) handleGetRuntimeSettings(c *gin.Context) {
	a.settingsCall(c, func(s *runtimesettings.Service) (any, error) { return s.Get() })
}

func (a *App) handlePatchRuntimeSettings(c *gin.Context) {
	var req runtimesettings.PatchRequest
	if !bindStrict(c, &req) {
		return
	}
	a.settingsCall(c, func(s *runtimesettings.Service) (any, error) { return s.Patch(c.Request.Context(), req) })
}

type settingsExport struct {
	Settings runtimesettings.Doc `json:"settings"`
}

func (a *App) handleExportRuntimeSettings(c *gin.Context) {
	a.settingsCall(c, func(s *runtimesettings.Service) (any, error) {
		snap, err := s.Get()
		return settingsExport{Settings: snap.Settings}, err
	})
}

func (a *App) handleImportRuntimeSettings(c *gin.Context) {
	var req settingsExport
	if !bindStrict(c, &req) {
		return
	}
	a.settingsCall(c, func(s *runtimesettings.Service) (any, error) { return s.Import(c.Request.Context(), req.Settings) })
}

func (a *App) handlePreviewCursorMcpImport(c *gin.Context) {
	var req struct {
		ExistingIDs []string `json:"existing_ids"`
	}
	if !bindStrict(c, &req) {
		return
	}
	a.settingsCall(c, func(s *runtimesettings.Service) (any, error) {
		servers, err := s.CursorServers(req.ExistingIDs)
		return gin.H{"servers": servers}, err
	})
}

func (a *App) handleListGateways(c *gin.Context) {
	list := []gatewaysup.Status{}
	if a.gateways != nil {
		list = a.gateways.Status()
	}
	c.JSON(http.StatusOK, gin.H{"gateways": list})
}

func (a *App) handleFetchProviderModels(c *gin.Context) {
	if rejectForeignOrigin(c) {
		return
	}
	var req struct {
		ProviderID string  `json:"provider_id"`
		Method     string  `json:"method"`
		BaseURL    string  `json:"base_url"`
		APIKey     *string `json:"api_key"`
	}
	if !bindStrict(c, &req) {
		return
	}
	key := ""
	if req.APIKey != nil {
		key = strings.TrimSpace(*req.APIKey)
	}
	if (req.APIKey == nil || settingsapply.IsSecretSentinel(key)) && needsKey(req.Method) {
		key = ""
		if a.settings != nil && req.ProviderID != "" {
			stored, err := a.settings.ProviderKey(req.ProviderID, req.Method, req.BaseURL)
			if err != nil {
				writeError(c, http.StatusBadRequest, "bad_request", err.Error())
				return
			}
			key = stored
		}
	}
	models, err := a.discovery.Models(c.Request.Context(), discovery.Request{Method: req.Method, BaseURL: req.BaseURL, APIKey: key})
	if err != nil {
		writeError(c, http.StatusBadRequest, "model_lookup_failed", err.Error())
		return
	}
	c.JSON(http.StatusOK, gin.H{"models": models})
}

func needsKey(method string) bool {
	switch method {
	case config.ProviderCodex, config.ProviderXAI, config.ProviderOllama, config.ProviderOpencodeGo:
		return false
	}
	return true
}

func (a *App) handleGetOllamaHealth(c *gin.Context) {
	health, err := a.discovery.OllamaHealth(c.Request.Context(), c.Query("base_url"))
	if err != nil {
		writeError(c, http.StatusBadRequest, "bad_request", err.Error())
		return
	}
	c.JSON(http.StatusOK, health)
}

func (a *App) handleListOllamaModels(c *gin.Context) {
	list, err := a.discovery.OllamaModels(c.Request.Context(), c.Query("base_url"))
	if err != nil {
		writeError(c, http.StatusBadRequest, "bad_request", err.Error())
		return
	}
	c.JSON(http.StatusOK, list)
}

type pullEvent struct {
	Type string `json:"type"`
	discovery.PullProgress
	Models []discovery.OllamaModel `json:"models,omitempty"`
	Error  string                  `json:"error,omitempty"`
}

func (a *App) handlePullOllamaModel(c *gin.Context) {
	if rejectForeignOrigin(c) {
		return
	}
	var req struct {
		BaseURL   string `json:"base_url"`
		CatalogID string `json:"catalog_id"`
		Model     string `json:"model"`
	}
	if !bindStrict(c, &req) {
		return
	}
	c.Header("Content-Type", "text/event-stream")
	c.Header("Cache-Control", "no-cache")
	send := func(ev pullEvent) {
		_ = writeSSE(c.Writer, ev)
		c.Writer.Flush()
	}
	res, err := a.puller.Pull(c.Request.Context(), req.BaseURL, req.CatalogID, req.Model, func(p discovery.PullProgress) {
		send(pullEvent{Type: "progress", PullProgress: p})
	})
	if err != nil {
		send(pullEvent{Type: "error", Error: err.Error()})
		return
	}
	send(pullEvent{Type: "result", PullProgress: discovery.PullProgress{Model: res.Model, Done: true}, Models: res.Models})
}

func (a *App) handleCancelOllamaPull(c *gin.Context) {
	if rejectForeignOrigin(c) {
		return
	}
	model := a.puller.Cancel()
	out := gin.H{"cancelled": model != ""}
	if model != "" {
		out["model"] = model
	}
	c.JSON(http.StatusOK, out)
}

// memorySettingsView is the memory config clients may see.
func (a *App) memorySettingsView() config.MemoryConfig {
	view := a.config.EffectiveMemoryConfig()
	view.Embedding.APIKey = settingsapply.RedactSecret(view.Embedding.APIKey)
	return view
}

// restoreEmbeddingKey replaces a redacted or omitted key with the stored one.
func (a *App) restoreEmbeddingKey(emb config.MemoryEmbeddingConfig) config.MemoryEmbeddingConfig {
	if emb.APIKey != "" && !settingsapply.IsSecretSentinel(emb.APIKey) {
		return emb
	}
	sentinel := emb.APIKey != ""
	emb.APIKey = ""
	stored := a.config.Memory.Embedding
	id := strings.TrimSpace(emb.ProviderID)
	if p := a.config.FindProvider(id); id != "" && p != nil {
		if sentinel || id == stored.ProviderID {
			emb.APIKey = p.APIKey
		}
		return emb
	}
	sameTarget := id == strings.TrimSpace(stored.ProviderID) && strings.TrimSpace(emb.BaseURL) == strings.TrimSpace(stored.BaseURL)
	if sameTarget && strings.TrimSpace(emb.Model) != "" {
		emb.APIKey = stored.APIKey
	}
	return emb
}
