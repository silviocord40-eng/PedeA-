CREATE TYPE "public"."forma_recebimento" AS ENUM('dinheiro', 'debito', 'credito', 'pix', 'app');--> statement-breakpoint
CREATE TYPE "public"."situacao_comanda" AS ENUM('aberta', 'fechada', 'cancelada');--> statement-breakpoint
CREATE TABLE "comandas" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"restaurante_id" uuid NOT NULL,
	"pedido_id" uuid NOT NULL,
	"numero" integer NOT NULL,
	"dia" text NOT NULL,
	"situacao" "situacao_comanda" DEFAULT 'aberta' NOT NULL,
	"valor_centavos" integer NOT NULL,
	"forma" "forma_recebimento",
	"recebido_centavos" integer,
	"troco_centavos" integer,
	"fechada_por" uuid,
	"aberta_em" timestamp with time zone DEFAULT now() NOT NULL,
	"fechada_em" timestamp with time zone,
	CONSTRAINT "comandas_pedido_id_unique" UNIQUE("pedido_id")
);
--> statement-breakpoint
ALTER TABLE "restaurantes" ADD COLUMN "ultima_comanda" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "restaurantes" ADD COLUMN "dia_ultima_comanda" text;--> statement-breakpoint
ALTER TABLE "comandas" ADD CONSTRAINT "comandas_restaurante_id_restaurantes_id_fk" FOREIGN KEY ("restaurante_id") REFERENCES "public"."restaurantes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "comandas" ADD CONSTRAINT "comandas_pedido_id_pedidos_id_fk" FOREIGN KEY ("pedido_id") REFERENCES "public"."pedidos"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "comandas" ADD CONSTRAINT "comandas_fechada_por_usuarios_id_fk" FOREIGN KEY ("fechada_por") REFERENCES "public"."usuarios"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "comanda_restaurante_dia" ON "comandas" USING btree ("restaurante_id","dia");--> statement-breakpoint
CREATE INDEX "comanda_restaurante_situacao" ON "comandas" USING btree ("restaurante_id","situacao");--> statement-breakpoint
-- Pedidos que já estavam em andamento ganham comanda, numerada no dia de hoje.
INSERT INTO "comandas" ("restaurante_id", "pedido_id", "numero", "dia", "valor_centavos", "aberta_em")
SELECT "restaurante_id", "id",
  row_number() OVER (PARTITION BY "restaurante_id" ORDER BY "criado_em"),
  to_char(timezone('UTC', now()) - interval '3 hours', 'YYYY-MM-DD'),
  "total_centavos", "criado_em"
FROM "pedidos"
WHERE "status" NOT IN ('aguardando_pagamento', 'recusado', 'entregue', 'servido', 'cancelado');--> statement-breakpoint
UPDATE "restaurantes" r SET
  "ultima_comanda" = c.qtd,
  "dia_ultima_comanda" = to_char(timezone('UTC', now()) - interval '3 hours', 'YYYY-MM-DD')
FROM (SELECT "restaurante_id", count(*)::int AS qtd FROM "comandas" GROUP BY "restaurante_id") c
WHERE c."restaurante_id" = r."id";
