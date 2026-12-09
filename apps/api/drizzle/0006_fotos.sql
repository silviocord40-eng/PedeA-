CREATE TABLE "imagens" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"usuario_id" uuid NOT NULL,
	"tipo" text NOT NULL,
	"dados" "bytea" NOT NULL,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "entregadores" ADD COLUMN "foto_url" text;--> statement-breakpoint
ALTER TABLE "restaurantes" ADD COLUMN "logo_url" text;--> statement-breakpoint
ALTER TABLE "restaurantes" ADD COLUMN "foto_url" text;--> statement-breakpoint
ALTER TABLE "imagens" ADD CONSTRAINT "imagens_usuario_id_usuarios_id_fk" FOREIGN KEY ("usuario_id") REFERENCES "public"."usuarios"("id") ON DELETE cascade ON UPDATE no action;