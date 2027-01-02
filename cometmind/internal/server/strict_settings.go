package server

import (
	"context"

	"github.com/Cometline/cometline/cometmind/internal/apigen"
)

func (s *strictServer) GetRuntimeSettings(ctx context.Context, _ apigen.GetRuntimeSettingsRequestObject) (apigen.GetRuntimeSettingsResponseObject, error) {
	delegateGin(ctx, s.app.handleGetRuntimeSettings)
	return nil, nil
}

func (s *strictServer) PatchRuntimeSettings(ctx context.Context, _ apigen.PatchRuntimeSettingsRequestObject) (apigen.PatchRuntimeSettingsResponseObject, error) {
	delegateGin(ctx, s.app.handlePatchRuntimeSettings)
	return nil, nil
}

func (s *strictServer) ExportRuntimeSettings(ctx context.Context, _ apigen.ExportRuntimeSettingsRequestObject) (apigen.ExportRuntimeSettingsResponseObject, error) {
	delegateGin(ctx, s.app.handleExportRuntimeSettings)
	return nil, nil
}

func (s *strictServer) ImportRuntimeSettings(ctx context.Context, _ apigen.ImportRuntimeSettingsRequestObject) (apigen.ImportRuntimeSettingsResponseObject, error) {
	delegateGin(ctx, s.app.handleImportRuntimeSettings)
	return nil, nil
}

func (s *strictServer) PreviewCursorMcpImport(ctx context.Context, _ apigen.PreviewCursorMcpImportRequestObject) (apigen.PreviewCursorMcpImportResponseObject, error) {
	delegateGin(ctx, s.app.handlePreviewCursorMcpImport)
	return nil, nil
}

func (s *strictServer) ListGateways(ctx context.Context, _ apigen.ListGatewaysRequestObject) (apigen.ListGatewaysResponseObject, error) {
	delegateGin(ctx, s.app.handleListGateways)
	return nil, nil
}

func (s *strictServer) FetchProviderModels(ctx context.Context, _ apigen.FetchProviderModelsRequestObject) (apigen.FetchProviderModelsResponseObject, error) {
	delegateGin(ctx, s.app.handleFetchProviderModels)
	return nil, nil
}

func (s *strictServer) GetOllamaHealth(ctx context.Context, _ apigen.GetOllamaHealthRequestObject) (apigen.GetOllamaHealthResponseObject, error) {
	delegateGin(ctx, s.app.handleGetOllamaHealth)
	return nil, nil
}

func (s *strictServer) ListOllamaModels(ctx context.Context, _ apigen.ListOllamaModelsRequestObject) (apigen.ListOllamaModelsResponseObject, error) {
	delegateGin(ctx, s.app.handleListOllamaModels)
	return nil, nil
}

func (s *strictServer) CancelOllamaPull(ctx context.Context, _ apigen.CancelOllamaPullRequestObject) (apigen.CancelOllamaPullResponseObject, error) {
	delegateGin(ctx, s.app.handleCancelOllamaPull)
	return nil, nil
}
