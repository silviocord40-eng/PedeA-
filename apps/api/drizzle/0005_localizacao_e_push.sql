CREATE TABLE "dispositivos" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"usuario_id" uuid NOT NULL,
	"token" text NOT NULL,
	"plataforma" text NOT NULL,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "dispositivos_token_unique" UNIQUE("token")
);
--> statement-breakpoint
ALTER TABLE "entregadores" ADD COLUMN "latitude" double precision;--> statement-breakpoint
ALTER TABLE "entregadores" ADD COLUMN "longitude" double precision;--> statement-breakpoint
ALTER TABLE "entregadores" ADD COLUMN "localizacao_em" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "dispositivos" ADD CONSTRAINT "dispositivos_usuario_id_usuarios_id_fk" FOREIGN KEY ("usuario_id") REFERENCES "public"."usuarios"("id") ON DELETE cascade ON UPDATE no action;