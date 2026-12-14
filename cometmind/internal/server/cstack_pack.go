package server

import (
	"net/http"

	"github.com/Cometline/cometline/cometmind/internal/cstack"
	"github.com/gin-gonic/gin"
)

func (a *App) handleGetCstackPack(c *gin.Context) {
	status, err := cstack.Status(c.Request.Context(), c.Query("check") == "1")
	if err != nil {
		writeError(c, http.StatusInternalServerError, "cstack_pack_status_failed", err.Error())
		return
	}
	c.JSON(http.StatusOK, status)
}

func (a *App) handleUpdateCstackPack(c *gin.Context) {
	status, err := cstack.Update(c.Request.Context())
	if err != nil {
		writeError(c, http.StatusBadGateway, "cstack_pack_update_failed", err.Error())
		return
	}
	c.JSON(http.StatusOK, status)
}
