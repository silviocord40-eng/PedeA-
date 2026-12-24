ALTER TYPE "public"."papel_usuario" ADD VALUE 'gestor';--> statement-breakpoint
ALTER TYPE "public"."status_cobranca" ADD VALUE 'em_analise';--> statement-breakpoint
CREATE TABLE "gestores" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"usuario_id" uuid NOT NULL,
	"habilitado" boolean DEFAULT true NOT NULL,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "gestores_usuario_id_unique" UNIQUE("usuario_id")
);
--> statement-breakpoint
CREATE TABLE "pedidos_excluidos" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"restaurante_id" uuid NOT NULL,
	"numero" text NOT NULL,
	"comanda_numero" integer,
	"modo" "modo_pedido" NOT NULL,
	"status" "status_pedido" NOT NULL,
	"total_centavos" integer NOT NULL,
	"itens_texto" text NOT NULL,
	"motivo" text NOT NULL,
	"usuario_id" uuid,
	"pedido_criado_em" timestamp with time zone NOT NULL,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "despesas" ADD COLUMN "funcionario_id" uuid;--> statement-breakpoint
ALTER TABLE "funcionarios" ADD COLUMN "salario_centavos" integer;--> statement-breakpoint
ALTER TABLE "historico_status_pedido" ADD COLUMN "motivo" text;--> statement-breakpoint
ALTER TABLE "itens_cardapio" ADD COLUMN "estoque" integer;--> statement-breakpoint
ALTER TABLE "itens_cardapio" ADD COLUMN "estoque_minimo" integer;--> statement-breakpoint
ALTER TABLE "itens_pedido" ADD COLUMN "estoque_baixado" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "usuarios" ADD COLUMN "excluido_em" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "gestores" ADD CONSTRAINT "gestores_usuario_id_usuarios_id_fk" FOREIGN KEY ("usuario_id") REFERENCES "public"."usuarios"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pedidos_excluidos" ADD CONSTRAINT "pedidos_excluidos_restaurante_id_restaurantes_id_fk" FOREIGN KEY ("restaurante_id") REFERENCES "public"."restaurantes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pedidos_excluidos" ADD CONSTRAINT "pedidos_excluidos_usuario_id_usuarios_id_fk" FOREIGN KEY ("usuario_id") REFERENCES "public"."usuarios"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "pedido_excluido_restaurante" ON "pedidos_excluidos" USING btree ("restaurante_id","criado_em");--> statement-breakpoint
ALTER TABLE "despesas" ADD CONSTRAINT "despesas_funcionario_id_funcionarios_id_fk" FOREIGN KEY ("funcionario_id") REFERENCES "public"."funcionarios"("id") ON DELETE set null ON UPDATE no action;