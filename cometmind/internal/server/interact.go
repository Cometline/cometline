package server

import (
	"net/http"

	"github.com/Cometline/cometline/cometmind/internal/interact"
	"github.com/gin-gonic/gin"
)

type answerQuestionRequest struct {
	Answers []interact.Answer `json:"answers"`
}

func (a *App) handleGetSessionTodos(c *gin.Context) {
	if a.todos == nil {
		c.JSON(http.StatusOK, gin.H{"todos": []interact.Todo{}})
		return
	}
	c.JSON(http.StatusOK, gin.H{"todos": a.todos.Get(c.Param("id"))})
}

func (a *App) handleGetPendingQuestion(c *gin.Context) {
	if a.questions == nil {
		c.JSON(http.StatusOK, gin.H{"pending": false})
		return
	}
	req, ok := a.questions.Pending(c.Param("id"))
	if !ok {
		c.JSON(http.StatusOK, gin.H{"pending": false})
		return
	}
	c.JSON(http.StatusOK, gin.H{"pending": true, "question": req})
}

func (a *App) handleAnswerQuestion(c *gin.Context) {
	if a.questions == nil {
		writeError(c, http.StatusServiceUnavailable, "unavailable", "questions are not configured")
		return
	}
	useOriginalBody(c)
	var body answerQuestionRequest
	if err := c.ShouldBindJSON(&body); err != nil {
		writeError(c, http.StatusBadRequest, "bad_request", "answers are required")
		return
	}
	if len(body.Answers) == 0 {
		writeError(c, http.StatusBadRequest, "bad_request", "answers are required")
		return
	}
	pending, ok := a.questions.Pending(c.Param("id"))
	if !ok {
		writeError(c, http.StatusNotFound, "not_found", "no pending question")
		return
	}
	if err := a.questions.Answer(pending.ID, body.Answers); err != nil {
		writeError(c, http.StatusConflict, "conflict", err.Error())
		return
	}
	c.JSON(http.StatusOK, gin.H{"status": "answered"})
}
