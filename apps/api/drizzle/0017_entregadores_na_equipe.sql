ALTER TABLE "funcionarios" ADD COLUMN "entregador_id" uuid;--> statement-breakpoint
ALTER TABLE "funcionarios" ADD CONSTRAINT "funcionarios_entregador_id_entregadores_id_fk" FOREIGN KEY ("entregador_id") REFERENCES "public"."entregadores"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
-- Profissionais com cargo de entregador passam a usar o registro de entregador com o mesmo celular.
UPDATE "funcionarios" f SET "entregador_id" = e."id" FROM "entregadores" e
  WHERE f."cargo" = 'entregador' AND f."ativo" AND f."entregador_id" IS NULL
    AND e."restaurante_id" = f."restaurante_id" AND e."telefone" = f."telefone";--> statement-breakpoint
INSERT INTO "entregadores" ("restaurante_id", "nome", "telefone", "foto_url")
  SELECT "restaurante_id", "nome", "telefone", "foto_url" FROM "funcionarios"
  WHERE "cargo" = 'entregador' AND "ativo" AND "habilitado" AND "entregador_id" IS NULL AND "telefone" IS NOT NULL
  ON CONFLICT DO NOTHING;--> statement-breakpoint
UPDATE "funcionarios" f SET "entregador_id" = e."id" FROM "entregadores" e
  WHERE f."cargo" = 'entregador' AND f."ativo" AND f."entregador_id" IS NULL
    AND e."restaurante_id" = f."restaurante_id" AND e."telefone" = f."telefone";--> statement-breakpoint
UPDATE "entregadores" e SET "ativo" = true, "nome" = f."nome" FROM "funcionarios" f
  WHERE e."id" = f."entregador_id" AND f."cargo" = 'entregador' AND f."ativo" AND f."habilitado";--> statement-breakpoint
-- Entregadores cadastrados na tela antiga aparecem em Profissionais.
INSERT INTO "funcionarios" ("restaurante_id", "nome", "telefone", "cargo", "foto_url", "entregador_id")
  SELECT e."restaurante_id", e."nome", e."telefone", 'entregador', e."foto_url", e."id" FROM "entregadores" e
  WHERE e."ativo" AND NOT EXISTS (SELECT 1 FROM "funcionarios" f WHERE f."entregador_id" = e."id" AND f."ativo");
