ALTER TABLE "funcionarios" ADD COLUMN "funcao_descricao" text;--> statement-breakpoint
ALTER TABLE "funcionarios" ADD COLUMN "endereco" text;--> statement-breakpoint
ALTER TABLE "itens_cardapio" ADD COLUMN "tempo_preparo_min" integer;--> statement-breakpoint
ALTER TABLE "restaurantes" ADD COLUMN "descricao" text;--> statement-breakpoint
ALTER TABLE "restaurantes" ADD COLUMN "horarios" jsonb DEFAULT '[]'::jsonb NOT NULL;