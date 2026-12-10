ALTER TABLE "funcionarios" ADD COLUMN "funcao_id" text;--> statement-breakpoint
ALTER TABLE "restaurantes" ADD COLUMN "funcoes" jsonb DEFAULT '[]'::jsonb NOT NULL;