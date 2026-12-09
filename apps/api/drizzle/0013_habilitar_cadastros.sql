ALTER TABLE "categorias" ADD COLUMN "ativa" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "funcionarios" ADD COLUMN "habilitado" boolean DEFAULT true NOT NULL;