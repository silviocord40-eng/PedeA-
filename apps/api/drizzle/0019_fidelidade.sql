ALTER TABLE "itens_cardapio" ADD COLUMN "fidelidade_meta" integer;--> statement-breakpoint
ALTER TABLE "itens_pedido" ADD COLUMN "brinde" boolean DEFAULT false NOT NULL;