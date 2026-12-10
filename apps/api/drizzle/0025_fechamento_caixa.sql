CREATE TABLE "caixas" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"restaurante_id" uuid NOT NULL,
	"valor_inicial_centavos" integer DEFAULT 0 NOT NULL,
	"aberto_por" uuid,
	"aberto_em" timestamp with time zone DEFAULT now() NOT NULL,
	"fechado_por" uuid,
	"fechado_em" timestamp with time zone,
	"esperado" jsonb,
	"contado" jsonb,
	"observacao" text
);
--> statement-breakpoint
ALTER TABLE "comandas" ADD COLUMN "caixa_id" uuid;--> statement-breakpoint
ALTER TABLE "caixas" ADD CONSTRAINT "caixas_restaurante_id_restaurantes_id_fk" FOREIGN KEY ("restaurante_id") REFERENCES "public"."restaurantes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "caixas" ADD CONSTRAINT "caixas_aberto_por_usuarios_id_fk" FOREIGN KEY ("aberto_por") REFERENCES "public"."usuarios"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "caixas" ADD CONSTRAINT "caixas_fechado_por_usuarios_id_fk" FOREIGN KEY ("fechado_por") REFERENCES "public"."usuarios"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "caixa_aberto_por_restaurante" ON "caixas" USING btree ("restaurante_id") WHERE "caixas"."fechado_em" is null;--> statement-breakpoint
CREATE INDEX "caixa_restaurante_aberto_em" ON "caixas" USING btree ("restaurante_id","aberto_em");--> statement-breakpoint
ALTER TABLE "comandas" ADD CONSTRAINT "comandas_caixa_id_caixas_id_fk" FOREIGN KEY ("caixa_id") REFERENCES "public"."caixas"("id") ON DELETE set null ON UPDATE no action;