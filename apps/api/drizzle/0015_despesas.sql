CREATE TABLE "despesas" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"restaurante_id" uuid NOT NULL,
	"descricao" text NOT NULL,
	"categoria" text NOT NULL,
	"valor_centavos" integer NOT NULL,
	"tipo" text NOT NULL,
	"data" text NOT NULL,
	"fim_mes" text,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "despesas" ADD CONSTRAINT "despesas_restaurante_id_restaurantes_id_fk" FOREIGN KEY ("restaurante_id") REFERENCES "public"."restaurantes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "despesa_restaurante" ON "despesas" USING btree ("restaurante_id");