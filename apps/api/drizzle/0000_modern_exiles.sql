CREATE TYPE "public"."modo_pedido" AS ENUM('delivery', 'mesa');--> statement-breakpoint
CREATE TYPE "public"."papel_usuario" AS ENUM('cliente', 'restaurante', 'entregador', 'admin');--> statement-breakpoint
CREATE TYPE "public"."situacao_cadastro" AS ENUM('pendente', 'aprovado', 'recusado');--> statement-breakpoint
CREATE TYPE "public"."status_cobranca" AS ENUM('pendente', 'paga', 'falhou', 'estornada');--> statement-breakpoint
CREATE TYPE "public"."status_pedido" AS ENUM('aguardando_pagamento', 'pago', 'recebido', 'aceito', 'recusado', 'em_preparo', 'pronto', 'em_rota', 'entregue', 'servido', 'cancelado');--> statement-breakpoint
CREATE TABLE "adicionais" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"grupo_id" uuid NOT NULL,
	"nome" text NOT NULL,
	"preco_centavos" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "assinaturas" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"restaurante_id" uuid NOT NULL,
	"teste_iniciado_em" timestamp with time zone NOT NULL,
	"pago_ate" timestamp with time zone,
	"assinatura_gateway_id" text,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "assinaturas_restaurante_id_unique" UNIQUE("restaurante_id")
);
--> statement-breakpoint
CREATE TABLE "categorias" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"restaurante_id" uuid NOT NULL,
	"nome" text NOT NULL,
	"ordem" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "cobrancas_assinatura" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"assinatura_id" uuid NOT NULL,
	"valor_centavos" integer NOT NULL,
	"referente_a" timestamp with time zone NOT NULL,
	"status" "status_cobranca" DEFAULT 'pendente' NOT NULL,
	"cobranca_gateway_id" text,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "contas_mesa" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"mesa_id" uuid NOT NULL,
	"aberta_em" timestamp with time zone DEFAULT now() NOT NULL,
	"paga_em" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "enderecos" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"usuario_id" uuid NOT NULL,
	"apelido" text,
	"cep" text NOT NULL,
	"logradouro" text NOT NULL,
	"numero" text NOT NULL,
	"complemento" text,
	"bairro" text NOT NULL,
	"cidade" text NOT NULL,
	"uf" text NOT NULL,
	"latitude" text,
	"longitude" text
);
--> statement-breakpoint
CREATE TABLE "entregadores" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"restaurante_id" uuid NOT NULL,
	"usuario_id" uuid,
	"nome" text NOT NULL,
	"telefone" text NOT NULL,
	"disponivel" boolean DEFAULT false NOT NULL,
	"ativo" boolean DEFAULT true NOT NULL,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "grupos_adicionais" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"item_id" uuid NOT NULL,
	"nome" text NOT NULL,
	"minimo" integer DEFAULT 0 NOT NULL,
	"maximo" integer DEFAULT 1 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "historico_status_pedido" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"pedido_id" uuid NOT NULL,
	"de" "status_pedido",
	"para" "status_pedido" NOT NULL,
	"ator" text NOT NULL,
	"usuario_id" uuid,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "itens_cardapio" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"restaurante_id" uuid NOT NULL,
	"categoria_id" uuid,
	"nome" text NOT NULL,
	"descricao" text,
	"preco_centavos" integer NOT NULL,
	"foto_url" text,
	"disponivel" boolean DEFAULT true NOT NULL,
	"ordem" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "itens_pedido" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"pedido_id" uuid NOT NULL,
	"item_id" uuid,
	"nome" text NOT NULL,
	"preco_unitario_centavos" integer NOT NULL,
	"quantidade" integer NOT NULL,
	"adicionais_texto" text,
	"observacao" text
);
--> statement-breakpoint
CREATE TABLE "mesas" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"restaurante_id" uuid NOT NULL,
	"numero" text NOT NULL,
	"codigo_qr" text NOT NULL,
	"ativa" boolean DEFAULT true NOT NULL,
	CONSTRAINT "mesas_codigo_qr_unique" UNIQUE("codigo_qr")
);
--> statement-breakpoint
CREATE TABLE "pedidos" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"restaurante_id" uuid NOT NULL,
	"cliente_id" uuid,
	"modo" "modo_pedido" NOT NULL,
	"status" "status_pedido" NOT NULL,
	"endereco_id" uuid,
	"entregador_id" uuid,
	"codigo_entrega" text,
	"taxa_entrega_centavos" integer DEFAULT 0 NOT NULL,
	"pagamento_gateway_id" text,
	"conta_mesa_id" uuid,
	"subtotal_centavos" integer NOT NULL,
	"total_centavos" integer NOT NULL,
	"observacao" text,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "restaurantes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"dono_id" uuid NOT NULL,
	"nome" text NOT NULL,
	"cnpj" text NOT NULL,
	"telefone" text NOT NULL,
	"endereco_texto" text NOT NULL,
	"cidade" text DEFAULT 'Vila Velha' NOT NULL,
	"uf" text DEFAULT 'ES' NOT NULL,
	"situacao" "situacao_cadastro" DEFAULT 'pendente' NOT NULL,
	"aberto" boolean DEFAULT false NOT NULL,
	"aceita_delivery" boolean DEFAULT true NOT NULL,
	"taxa_entrega_centavos" integer DEFAULT 0 NOT NULL,
	"raio_entrega_metros" integer,
	"conta_gateway_id" text,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "restaurantes_cnpj_unique" UNIQUE("cnpj")
);
--> statement-breakpoint
CREATE TABLE "usuarios" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"nome" text NOT NULL,
	"telefone" text NOT NULL,
	"email" text,
	"papel" "papel_usuario" DEFAULT 'cliente' NOT NULL,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "usuarios_telefone_unique" UNIQUE("telefone")
);
--> statement-breakpoint
ALTER TABLE "adicionais" ADD CONSTRAINT "adicionais_grupo_id_grupos_adicionais_id_fk" FOREIGN KEY ("grupo_id") REFERENCES "public"."grupos_adicionais"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "assinaturas" ADD CONSTRAINT "assinaturas_restaurante_id_restaurantes_id_fk" FOREIGN KEY ("restaurante_id") REFERENCES "public"."restaurantes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "categorias" ADD CONSTRAINT "categorias_restaurante_id_restaurantes_id_fk" FOREIGN KEY ("restaurante_id") REFERENCES "public"."restaurantes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cobrancas_assinatura" ADD CONSTRAINT "cobrancas_assinatura_assinatura_id_assinaturas_id_fk" FOREIGN KEY ("assinatura_id") REFERENCES "public"."assinaturas"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "contas_mesa" ADD CONSTRAINT "contas_mesa_mesa_id_mesas_id_fk" FOREIGN KEY ("mesa_id") REFERENCES "public"."mesas"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "enderecos" ADD CONSTRAINT "enderecos_usuario_id_usuarios_id_fk" FOREIGN KEY ("usuario_id") REFERENCES "public"."usuarios"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "entregadores" ADD CONSTRAINT "entregadores_restaurante_id_restaurantes_id_fk" FOREIGN KEY ("restaurante_id") REFERENCES "public"."restaurantes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "entregadores" ADD CONSTRAINT "entregadores_usuario_id_usuarios_id_fk" FOREIGN KEY ("usuario_id") REFERENCES "public"."usuarios"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "grupos_adicionais" ADD CONSTRAINT "grupos_adicionais_item_id_itens_cardapio_id_fk" FOREIGN KEY ("item_id") REFERENCES "public"."itens_cardapio"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "historico_status_pedido" ADD CONSTRAINT "historico_status_pedido_pedido_id_pedidos_id_fk" FOREIGN KEY ("pedido_id") REFERENCES "public"."pedidos"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "historico_status_pedido" ADD CONSTRAINT "historico_status_pedido_usuario_id_usuarios_id_fk" FOREIGN KEY ("usuario_id") REFERENCES "public"."usuarios"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "itens_cardapio" ADD CONSTRAINT "itens_cardapio_restaurante_id_restaurantes_id_fk" FOREIGN KEY ("restaurante_id") REFERENCES "public"."restaurantes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "itens_cardapio" ADD CONSTRAINT "itens_cardapio_categoria_id_categorias_id_fk" FOREIGN KEY ("categoria_id") REFERENCES "public"."categorias"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "itens_pedido" ADD CONSTRAINT "itens_pedido_pedido_id_pedidos_id_fk" FOREIGN KEY ("pedido_id") REFERENCES "public"."pedidos"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "itens_pedido" ADD CONSTRAINT "itens_pedido_item_id_itens_cardapio_id_fk" FOREIGN KEY ("item_id") REFERENCES "public"."itens_cardapio"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mesas" ADD CONSTRAINT "mesas_restaurante_id_restaurantes_id_fk" FOREIGN KEY ("restaurante_id") REFERENCES "public"."restaurantes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pedidos" ADD CONSTRAINT "pedidos_restaurante_id_restaurantes_id_fk" FOREIGN KEY ("restaurante_id") REFERENCES "public"."restaurantes"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pedidos" ADD CONSTRAINT "pedidos_cliente_id_usuarios_id_fk" FOREIGN KEY ("cliente_id") REFERENCES "public"."usuarios"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pedidos" ADD CONSTRAINT "pedidos_endereco_id_enderecos_id_fk" FOREIGN KEY ("endereco_id") REFERENCES "public"."enderecos"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pedidos" ADD CONSTRAINT "pedidos_entregador_id_entregadores_id_fk" FOREIGN KEY ("entregador_id") REFERENCES "public"."entregadores"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pedidos" ADD CONSTRAINT "pedidos_conta_mesa_id_contas_mesa_id_fk" FOREIGN KEY ("conta_mesa_id") REFERENCES "public"."contas_mesa"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "restaurantes" ADD CONSTRAINT "restaurantes_dono_id_usuarios_id_fk" FOREIGN KEY ("dono_id") REFERENCES "public"."usuarios"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "entregador_restaurante_telefone" ON "entregadores" USING btree ("restaurante_id","telefone");--> statement-breakpoint
CREATE INDEX "item_restaurante" ON "itens_cardapio" USING btree ("restaurante_id");--> statement-breakpoint
CREATE UNIQUE INDEX "mesa_restaurante_numero" ON "mesas" USING btree ("restaurante_id","numero");--> statement-breakpoint
CREATE INDEX "pedido_restaurante_status" ON "pedidos" USING btree ("restaurante_id","status");