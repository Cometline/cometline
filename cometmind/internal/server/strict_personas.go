package server

import (
	"context"

	"github.com/Cometline/cometline/cometmind/internal/apigen"
)

func (s *strictServer) ListPersonas(ctx context.Context, _ apigen.ListPersonasRequestObject) (apigen.ListPersonasResponseObject, error) {
	delegateGin(ctx, s.app.handleListPersonas)
	return nil, nil
}

func (s *strictServer) SavePersona(ctx context.Context, _ apigen.SavePersonaRequestObject) (apigen.SavePersonaResponseObject, error) {
	delegateGin(ctx, s.app.handleSavePersona)
	return nil, nil
}

func (s *strictServer) DeletePersona(ctx context.Context, _ apigen.DeletePersonaRequestObject) (apigen.DeletePersonaResponseObject, error) {
	delegateGin(ctx, s.app.handleDeletePersona)
	return nil, nil
}

func (s *strictServer) InstallPersona(ctx context.Context, _ apigen.InstallPersonaRequestObject) (apigen.InstallPersonaResponseObject, error) {
	delegateGin(ctx, s.app.handleInstallPersona)
	return nil, nil
}

func (s *strictServer) ResetPersona(ctx context.Context, _ apigen.ResetPersonaRequestObject) (apigen.ResetPersonaResponseObject, error) {
	delegateGin(ctx, s.app.handleResetPersona)
	return nil, nil
}

func (s *strictServer) GetPersonaSoul(ctx context.Context, _ apigen.GetPersonaSoulRequestObject) (apigen.GetPersonaSoulResponseObject, error) {
	delegateGin(ctx, s.app.handleGetPersonaSoul)
	return nil, nil
}

func (s *strictServer) GetPersonaAvatar(ctx context.Context, _ apigen.GetPersonaAvatarRequestObject) (apigen.GetPersonaAvatarResponseObject, error) {
	delegateGin(ctx, s.app.handleGetPersonaAvatar)
	return nil, nil
}

func (s *strictServer) PatchPersonaPreferences(ctx context.Context, _ apigen.PatchPersonaPreferencesRequestObject) (apigen.PatchPersonaPreferencesResponseObject, error) {
	delegateGin(ctx, s.app.handlePatchPersonaPreferences)
	return nil, nil
}

func (s *strictServer) ListSoulReviews(ctx context.Context, _ apigen.ListSoulReviewsRequestObject) (apigen.ListSoulReviewsResponseObject, error) {
	delegateGin(ctx, s.app.handleListSoulReviews)
	return nil, nil
}

func (s *strictServer) ApproveSoulProposal(ctx context.Context, _ apigen.ApproveSoulProposalRequestObject) (apigen.ApproveSoulProposalResponseObject, error) {
	delegateGin(ctx, s.app.handleApproveSoulProposal)
	return nil, nil
}

func (s *strictServer) RejectSoulProposal(ctx context.Context, _ apigen.RejectSoulProposalRequestObject) (apigen.RejectSoulProposalResponseObject, error) {
	delegateGin(ctx, s.app.handleRejectSoulProposal)
	return nil, nil
}

func (s *strictServer) RestoreSoulHistory(ctx context.Context, _ apigen.RestoreSoulHistoryRequestObject) (apigen.RestoreSoulHistoryResponseObject, error) {
	delegateGin(ctx, s.app.handleRestoreSoulHistory)
	return nil, nil
}
