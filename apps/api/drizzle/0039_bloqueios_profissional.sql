CREATE TABLE "bloqueios_profissional" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"funcionario_id" uuid NOT NULL,
	"inicio" timestamp with time zone,
	"fim" timestamp with time zone,
	"dia" integer,
	"de" text,
	"ate" text,
	"motivo" text,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "bloqueio_pontual_ou_recorrente" CHECK (("bloqueios_profissional"."inicio" is not null and "bloqueios_profissional"."fim" is not null and "bloqueios_profissional"."dia" is null) or ("bloqueios_profissional"."inicio" is null and "bloqueios_profissional"."dia" is not null and "bloqueios_profissional"."de" is not null and "bloqueios_profissional"."ate" is not null))
);
--> statement-breakpoint
ALTER TABLE "bloqueios_profissional" ADD CONSTRAINT "bloqueios_profissional_funcionario_id_funcionarios_id_fk" FOREIGN KEY ("funcionario_id") REFERENCES "public"."funcionarios"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "bloqueio_funcionario" ON "bloqueios_profissional" USING btree ("funcionario_id");