ALTER TABLE "restaurantes" ADD COLUMN "conta_gateway_email" text;--> statement-breakpoint
ALTER TABLE "restaurantes" ADD COLUMN "conta_gateway_criada_em" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "usuarios" ADD COLUMN "cpf" text;--> statement-breakpoint
ALTER TABLE "usuarios" ADD COLUMN "gateway_cliente_id" text;