CREATE TABLE "funcionarios" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"restaurante_id" uuid NOT NULL,
	"nome" text NOT NULL,
	"telefone" text,
	"cargo" text NOT NULL,
	"cargo_descricao" text,
	"comissao_pontos_base" integer,
	"foto_url" text,
	"ativo" boolean DEFAULT true NOT NULL,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "mesas" ADD COLUMN "garcom_id" uuid;--> statement-breakpoint
ALTER TABLE "pedidos" ADD COLUMN "garcom_id" uuid;--> statement-breakpoint
ALTER TABLE "pedidos" ADD COLUMN "comissao_pontos_base" integer;--> statement-breakpoint
ALTER TABLE "restaurantes" ADD COLUMN "comissao_garcons" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "funcionarios" ADD CONSTRAINT "funcionarios_restaurante_id_restaurantes_id_fk" FOREIGN KEY ("restaurante_id") REFERENCES "public"."restaurantes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "funcionario_restaurante" ON "funcionarios" USING btree ("restaurante_id");--> statement-breakpoint
ALTER TABLE "mesas" ADD CONSTRAINT "mesas_garcom_id_funcionarios_id_fk" FOREIGN KEY ("garcom_id") REFERENCES "public"."funcionarios"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pedidos" ADD CONSTRAINT "pedidos_garcom_id_funcionarios_id_fk" FOREIGN KEY ("garcom_id") REFERENCES "public"."funcionarios"("id") ON DELETE set null ON UPDATE no action;