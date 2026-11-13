package server

import (
	"context"
	"strings"

	"service-vault/internal/store"
)

const projectAccountTablePrefix = "project:"

func projectAccountTableID(projectID string) string {
	if projectID == "" {
		return defaultAccountTableID
	}
	return projectAccountTablePrefix + projectID
}

func isPrimaryAccountTable(id string) bool {
	return id == defaultAccountTableID || strings.HasPrefix(id, projectAccountTablePrefix)
}

func projectAccountTable(project workspaceProject, base accountTable) accountTable {
	table := base
	table.workspaceMeta = project.workspaceMeta
	table.ID = projectAccountTableID(project.ID)
	table.ProjectID = project.ID
	table.Revision = 0
	if table.Name == "账号总表" || table.Name == "未分配项目" {
		table.Name = "账号表"
		table.Description = "此表的列、类型和编排仅用于当前项目。"
	}
	table.Columns = withoutProjectAssignment(base.Columns)
	return table
}

func withoutProjectAssignment(columns []accountColumn) []accountColumn {
	result := make([]accountColumn, 0, len(columns))
	for _, column := range columns {
		// Project ownership now belongs to the table. Preserve retyped/custom
		// fields, including any secrets stored under the old field ID.
		if column.ID != "projectId" || column.Type != "project" {
			result = append(result, column)
		}
	}
	for _, column := range result {
		if !column.Hidden {
			return result
		}
	}
	// Keep a valid, editable table if the old assignment was its only visible column.
	return append([]accountColumn(nil), columns...)
}

// Snapshot the old shared schema once, before serving requests. Accounts retain
// their IDs, timestamps and ciphertext; tableID resolves their existing owner.
// All snapshots and the migration marker commit in the same transaction.
func (s *Server) initProjectAccountTables(ctx context.Context) error {
	const migrationID = "account-project-tables-v1"
	var migrated bool
	err := s.readWorkspace(ctx, "migration", migrationID, &migrated)
	if err == nil {
		return nil
	}
	if !isNotFound(err) {
		return err
	}
	base, err := s.accountTable(ctx, defaultAccountTableID)
	if err != nil {
		return err
	}
	projects, err := workspaceList[workspaceProject](s, ctx, "project")
	if err != nil {
		return err
	}
	records := []store.WorkspaceRecord{}
	for _, project := range projects {
		var existing accountTable
		err := s.readWorkspace(ctx, "account-table", projectAccountTableID(project.ID), &existing)
		if err == nil {
			continue
		}
		if !isNotFound(err) {
			return err
		}
		table := projectAccountTable(project, base)
		record, err := s.encodeWorkspace("account-table", table.ID, table)
		if err != nil {
			return err
		}
		records = append(records, record)
	}
	var storedBase accountTable
	err = s.readWorkspace(ctx, "account-table", base.ID, &storedBase)
	if err != nil && !isNotFound(err) {
		return err
	}
	if err == nil {
		base.Columns = withoutProjectAssignment(base.Columns)
		if base.Name == "账号总表" {
			base.Name = "未分配项目"
			base.Description = defaultAccountTable().Description
		}
		base.Revision++ // Reject stale clients holding the previous shared schema.
		record, err := s.encodeWorkspace("account-table", base.ID, base)
		if err != nil {
			return err
		}
		records = append(records, record)
	}
	marker, err := s.encodeWorkspace("migration", migrationID, true)
	if err != nil {
		return err
	}
	records = append(records, marker)
	return s.store.SaveWorkspaceRecords(ctx, records)
}
