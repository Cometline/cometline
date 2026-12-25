package server

import (
	"context"

	"github.com/Cometline/cometline/cometmind/internal/apigen"
)

func (s *strictServer) SearchSpace(ctx context.Context, _ apigen.SearchSpaceRequestObject) (apigen.SearchSpaceResponseObject, error) {
	delegateGin(ctx, s.app.handleSearchSpace)
	return nil, nil
}

func (s *strictServer) CreateHandoff(ctx context.Context, _ apigen.CreateHandoffRequestObject) (apigen.CreateHandoffResponseObject, error) {
	delegateGin(ctx, s.app.handleCreateHandoff)
	return nil, nil
}
