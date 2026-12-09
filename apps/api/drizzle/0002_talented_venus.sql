CREATE TYPE "public"."forma_pagamento" AS ENUM('pix', 'cartao');--> statement-breakpoint
CREATE TABLE "pagamentos" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"pedido_id" uuid NOT NULL,
	"forma" "forma_pagamento" NOT NULL,
	"valor_centavos" integer NOT NULL,
	"status" "status_cobranca" DEFAULT 'pendente' NOT NULL,
	"gateway" text NOT NULL,
	"gateway_id" text NOT NULL,
	"pix_copia_e_cola" text,
	"url_pagamento" text,
	"pago_em" timestamp with time zone,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "pedidos" ADD COLUMN "endereco_entrega" text;--> statement-breakpoint
ALTER TABLE "pedidos" ADD COLUMN "forma_pagamento" "forma_pagamento";--> statement-breakpoint
ALTER TABLE "pedidos" ADD COLUMN "nome_cliente" text;--> statement-breakpoint
ALTER TABLE "pagamentos" ADD CONSTRAINT "pagamentos_pedido_id_pedidos_id_fk" FOREIGN KEY ("pedido_id") REFERENCES "public"."pedidos"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "pagamento_gateway" ON "pagamentos" USING btree ("gateway","gateway_id");