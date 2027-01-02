package server

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"

	"github.com/Cometline/cometline/cometmind/internal/persona"
	"github.com/gin-gonic/gin"
)

func writePersonaError(c *gin.Context, err error) {
	switch {
	case errors.Is(err, persona.ErrInvalid):
		writeError(c, http.StatusBadRequest, "bad_request", err.Error())
	case errors.Is(err, persona.ErrNotFound):
		writeError(c, http.StatusNotFound, "persona_not_found", err.Error())
	case errors.Is(err, persona.ErrConflict):
		writeError(c, http.StatusConflict, "persona_conflict", err.Error())
	default:
		writeError(c, http.StatusInternalServerError, "internal_error", err.Error())
	}
}

// bindStrict decodes a JSON object and rejects unknown fields.
func bindStrict(c *gin.Context, dst any) bool {
	raw, err := io.ReadAll(c.Request.Body)
	if err == nil {
		dec := json.NewDecoder(bytes.NewReader(raw))
		dec.DisallowUnknownFields()
		err = dec.Decode(dst)
	}
	if err != nil {
		writeError(c, http.StatusBadRequest, "bad_request", "invalid JSON body")
		return false
	}
	return true
}

// personaCall runs fn and writes its result, or 204 when fn returns nil.
func (a *App) personaCall(c *gin.Context, fn func(ctx context.Context, s *persona.Service) (any, error)) {
	if rejectForeignOrigin(c) {
		return
	}
	if a.personas == nil {
		writeError(c, http.StatusServiceUnavailable, "personas_unavailable", "personas are unavailable")
		return
	}
	out, err := fn(c.Request.Context(), a.personas)
	switch {
	case err != nil:
		writePersonaError(c, err)
	case out == nil:
		c.Status(http.StatusNoContent)
	default:
		c.JSON(http.StatusOK, out)
	}
}

func (a *App) handleListPersonas(c *gin.Context) {
	a.personaCall(c, func(ctx context.Context, s *persona.Service) (any, error) {
		r, err := s.Roster(ctx)
		return r.Redacted(), err
	})
}

func (a *App) handleSavePersona(c *gin.Context) {
	var req persona.SaveRequest
	if !bindStrict(c, &req) {
		return
	}
	a.personaCall(c, func(ctx context.Context, s *persona.Service) (any, error) { return s.Save(ctx, req) })
}

func (a *App) handleDeletePersona(c *gin.Context) {
	a.personaCall(c, func(ctx context.Context, s *persona.Service) (any, error) {
		return nil, s.Delete(ctx, c.Param("id"))
	})
}

func (a *App) handleInstallPersona(c *gin.Context) {
	a.personaCall(c, func(ctx context.Context, s *persona.Service) (any, error) {
		return s.Install(ctx, c.Param("id"))
	})
}

func (a *App) handleResetPersona(c *gin.Context) {
	a.personaCall(c, func(ctx context.Context, s *persona.Service) (any, error) {
		return nil, s.Reset(ctx, c.Param("id"))
	})
}

func (a *App) handleGetPersonaSoul(c *gin.Context) {
	a.personaCall(c, func(ctx context.Context, s *persona.Service) (any, error) {
		soul, err := s.Soul(ctx, c.Param("id"))
		return gin.H{"content": soul}, err
	})
}

func (a *App) handleGetPersonaAvatar(c *gin.Context) {
	a.personaCall(c, func(ctx context.Context, s *persona.Service) (any, error) {
		img, err := s.Avatar(ctx, c.Param("id"))
		return gin.H{"data_url": img.DataURL(), "revision": img.Revision}, err
	})
}

func (a *App) handlePatchPersonaPreferences(c *gin.Context) {
	var req persona.PreferencePatch
	if !bindStrict(c, &req) {
		return
	}
	a.personaCall(c, func(ctx context.Context, s *persona.Service) (any, error) {
		r, err := s.PatchPreferences(ctx, c.Param("id"), req)
		return r.Redacted(), err
	})
}

func (a *App) handleListSoulReviews(c *gin.Context) {
	a.personaCall(c, func(ctx context.Context, s *persona.Service) (any, error) {
		reviews, err := s.Reviews(ctx)
		return gin.H{"reviews": reviews}, err
	})
}

func (a *App) handleApproveSoulProposal(c *gin.Context) {
	a.personaCall(c, func(ctx context.Context, s *persona.Service) (any, error) {
		return s.Approve(ctx, c.Param("id"))
	})
}

func (a *App) handleRejectSoulProposal(c *gin.Context) {
	a.personaCall(c, func(ctx context.Context, s *persona.Service) (any, error) {
		return nil, s.Reject(ctx, c.Param("id"))
	})
}

func (a *App) handleRestoreSoulHistory(c *gin.Context) {
	a.personaCall(c, func(ctx context.Context, s *persona.Service) (any, error) {
		return s.Restore(ctx, c.Param("id"), c.Param("entryId"))
	})
}
