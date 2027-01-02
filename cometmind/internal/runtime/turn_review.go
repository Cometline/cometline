package runtime

import (
	"context"

	"github.com/Cometline/cometline/cometmind/internal/hiddenchild"
	"github.com/Cometline/cometline/cometmind/internal/logging"
	"github.com/Cometline/cometline/cometmind/internal/turnreview"
	"go.uber.org/zap"
)

// newTurnReview builds the one review service every runner shares.
func (r *Runtime) newTurnReview() *turnreview.Service {
	return turnreview.New(turnreview.Deps{
		Config:     r.Config,
		Sessions:   r.Sessions,
		Children:   r.hiddenChildren(),
		Supervisor: r.workers,
		Events:     r.Events,
		SkillUsed:  r.noteSkillUse,
	})
}

func (r *Runtime) hiddenChildren() *hiddenchild.Host {
	return hiddenchild.New(r.Sessions, r.runHiddenChild)
}

// noteSkillUse records a successful load_skill for the curator.
func (r *Runtime) noteSkillUse(name string) {
	if r.Curator == nil {
		return
	}
	if err := r.Curator.NoteUse(context.Background(), name); err != nil {
		logging.L().Warn("skills.curator.use_failed", zap.String("skill", name), zap.Error(err))
	}
}
