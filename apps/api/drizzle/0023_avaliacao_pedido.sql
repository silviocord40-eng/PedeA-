ALTER TABLE "pedidos" ADD COLUMN "avaliacao_nota" integer;--> statement-breakpoint
ALTER TABLE "pedidos" ADD COLUMN "avaliacao_observacao" text;--> statement-breakpoint
ALTER TABLE "pedidos" ADD COLUMN "avaliado_em" timestamp with time zone;