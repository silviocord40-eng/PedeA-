ALTER TYPE "public"."status_cobranca" ADD VALUE 'estorno_pendente';--> statement-breakpoint
CREATE TABLE "contas_mercado_pago" (
	"restaurante_id" uuid PRIMARY KEY NOT NULL,
	"mp_user_id" text NOT NULL,
	"access_token" text NOT NULL,
	"refresh_token" text NOT NULL,
	"expira_em" timestamp with time zone NOT NULL,
	"teste" boolean DEFAULT false NOT NULL,
	"nome" text,
	"reconectar" boolean DEFAULT false NOT NULL,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "pagamentos" ADD COLUMN "gateway_pagamento_id" text;--> statement-breakpoint
ALTER TABLE "pagamentos" ADD COLUMN "conferido_em" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "pagamentos" ADD COLUMN "estorno_erro" text;--> statement-breakpoint
ALTER TABLE "pagamentos" ADD COLUMN "estorno_tentado_em" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "pagamentos" ADD COLUMN "estorno_tentativas" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "restaurantes" ADD COLUMN "conta_gateway" text;--> statement-breakpoint
ALTER TABLE "contas_mercado_pago" ADD CONSTRAINT "contas_mercado_pago_restaurante_id_restaurantes_id_fk" FOREIGN KEY ("restaurante_id") REFERENCES "public"."restaurantes"("id") ON DELETE cascade ON UPDATE no action;