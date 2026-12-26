CREATE TABLE "contas_fiscais" (
	"restaurante_id" uuid PRIMARY KEY NOT NULL,
	"ativo" boolean DEFAULT false NOT NULL,
	"chave" text,
	"ambiente" text DEFAULT 'homologacao' NOT NULL,
	"chave_recusada" boolean DEFAULT false NOT NULL,
	"padrao" jsonb NOT NULL,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "notas_fiscais" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"restaurante_id" uuid NOT NULL,
	"situacao" text DEFAULT 'pendente' NOT NULL,
	"ambiente" text NOT NULL,
	"valor_centavos" integer NOT NULL,
	"numeros_comandas" jsonb NOT NULL,
	"dados" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"mensagem" text,
	"numero" text,
	"serie" text,
	"chave" text,
	"url" text,
	"autorizada_em" timestamp with time zone,
	"cancelar_motivo" text,
	"cancelamento_erro" text,
	"cancelada_em" timestamp with time zone,
	"tentativas" integer DEFAULT 0 NOT NULL,
	"proxima_tentativa_em" timestamp with time zone DEFAULT now() NOT NULL,
	"enviando_desde" timestamp with time zone,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "comandas" ADD COLUMN "nota_fiscal_id" uuid;--> statement-breakpoint
ALTER TABLE "itens_cardapio" ADD COLUMN "ncm" text;--> statement-breakpoint
ALTER TABLE "itens_cardapio" ADD COLUMN "cfop" text;--> statement-breakpoint
ALTER TABLE "itens_cardapio" ADD COLUMN "csosn" text;--> statement-breakpoint
ALTER TABLE "itens_cardapio" ADD COLUMN "cest" text;--> statement-breakpoint
ALTER TABLE "itens_cardapio" ADD COLUMN "origem" text;--> statement-breakpoint
ALTER TABLE "pedidos" ADD COLUMN "cpf_nota" text;--> statement-breakpoint
ALTER TABLE "contas_fiscais" ADD CONSTRAINT "contas_fiscais_restaurante_id_restaurantes_id_fk" FOREIGN KEY ("restaurante_id") REFERENCES "public"."restaurantes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notas_fiscais" ADD CONSTRAINT "notas_fiscais_restaurante_id_restaurantes_id_fk" FOREIGN KEY ("restaurante_id") REFERENCES "public"."restaurantes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "nota_fiscal_fila" ON "notas_fiscais" USING btree ("situacao","proxima_tentativa_em");--> statement-breakpoint
CREATE INDEX "nota_fiscal_restaurante" ON "notas_fiscais" USING btree ("restaurante_id","criado_em");--> statement-breakpoint
ALTER TABLE "comandas" ADD CONSTRAINT "comandas_nota_fiscal_id_notas_fiscais_id_fk" FOREIGN KEY ("nota_fiscal_id") REFERENCES "public"."notas_fiscais"("id") ON DELETE set null ON UPDATE no action;