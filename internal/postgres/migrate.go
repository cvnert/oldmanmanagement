package postgres

import (
	"context"
	"crypto/sha256"
	"embed"
	"fmt"

	"github.com/jackc/pgx/v5"
)

//go:embed migrations/*.sql
var migrations embed.FS

//go:embed demo.sql
var seed string

// Migrate runs inside the caller's transaction. The lock serializes concurrent startups.
func Migrate(ctx context.Context, tx pgx.Tx) error {
	if _, err := tx.Exec(ctx, `SELECT pg_advisory_xact_lock(482381019);
 CREATE SCHEMA IF NOT EXISTS community;
 CREATE TABLE IF NOT EXISTS community.schema_migrations(
 version text PRIMARY KEY, checksum text NOT NULL, applied_at timestamptz NOT NULL DEFAULT now())`); err != nil {
		return err
	}
	return checkMigrations(ctx, tx, true)
}

// Verify requires only SELECT rights. Production workers never execute DDL.
func Verify(ctx context.Context, db DB) error {
	return checkMigrations(ctx, db, false)
}

func checkMigrations(ctx context.Context, db DB, apply bool) error {
	files, err := migrations.ReadDir("migrations")
	if err != nil {
		return err
	}
	for _, file := range files {
		name := file.Name()
		sql, err := migrations.ReadFile("migrations/" + name)
		if err != nil {
			return err
		}
		checksum := fmt.Sprintf("%x", sha256.Sum256(sql))
		var saved string
		err = db.QueryRow(ctx, "SELECT checksum FROM community.schema_migrations WHERE version=$1", name).Scan(&saved)
		if err == nil {
			if saved != checksum {
				return fmt.Errorf("已执行的迁移文件发生变化 %s", name)
			}
			continue
		}
		if err != pgx.ErrNoRows || !apply {
			return fmt.Errorf("检查迁移 %s 失败: %w", name, err)
		}
		if _, err = db.Exec(ctx, string(sql)); err != nil {
			return fmt.Errorf("迁移 %s 失败: %w", name, err)
		}
		if _, err = db.Exec(ctx, "INSERT INTO community.schema_migrations(version,checksum) VALUES($1,$2)", name, checksum); err != nil {
			return err
		}
	}
	return nil
}

func Initialize(ctx context.Context, db DB, demo bool, password string) error {
	return pgx.BeginFunc(ctx, db, func(tx pgx.Tx) error {
		if err := Migrate(ctx, tx); err != nil {
			return err
		}
		if demo {
			if _, err := tx.Exec(ctx, seed); err != nil {
				return err
			}
		}
		return bootstrap(ctx, tx, demo, password)
	})
}
