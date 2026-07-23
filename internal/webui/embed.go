package webui

import (
	"embed"
	"io/fs"
)

// Docker builds the shadcn-admin frontend and copies its dist directory here
// before compiling the Go binary.
//
//go:embed all:dist
var embedded embed.FS

func Files() (fs.FS, error) {
	return fs.Sub(embedded, "dist")
}
