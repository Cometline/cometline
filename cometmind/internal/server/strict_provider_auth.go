package server

import (
	"context"

	"github.com/Cometline/cometline/cometmind/internal/apigen"
)

func (s *strictServer) GetProviderAuthStatus(ctx context.Context, _ apigen.GetProviderAuthStatusRequestObject) (apigen.GetProviderAuthStatusResponseObject, error) {
	delegateGin(ctx, s.app.handleProviderAuthStatus)
	return nil, nil
}

func (s *strictServer) StartProviderAuthFlow(ctx context.Context, _ apigen.StartProviderAuthFlowRequestObject) (apigen.StartProviderAuthFlowResponseObject, error) {
	delegateGin(ctx, s.app.handleStartProviderAuth)
	return nil, nil
}

func (s *strictServer) GetProviderAuthFlow(ctx context.Context, _ apigen.GetProviderAuthFlowRequestObject) (apigen.GetProviderAuthFlowResponseObject, error) {
	delegateGin(ctx, s.app.handleGetProviderAuth)
	return nil, nil
}

func (s *strictServer) CancelProviderAuthFlow(ctx context.Context, _ apigen.CancelProviderAuthFlowRequestObject) (apigen.CancelProviderAuthFlowResponseObject, error) {
	delegateGin(ctx, s.app.handleCancelProviderAuth)
	return nil, nil
}

func (s *strictServer) SubmitProviderAuthRedirect(ctx context.Context, _ apigen.SubmitProviderAuthRedirectRequestObject) (apigen.SubmitProviderAuthRedirectResponseObject, error) {
	delegateGin(ctx, s.app.handleSubmitProviderAuth)
	return nil, nil
}
