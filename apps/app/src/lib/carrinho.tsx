import { createContext, type ReactNode, useCallback, useContext, useMemo, useState } from 'react';

export interface LinhaCarrinho {
  chave: string;
  itemId: string;
  nome: string;
  quantidade: number;
  adicionais: string[];
  adicionaisTexto: string;
  precoUnitarioCentavos: number;
}

interface Carrinho {
  restauranteId: string | null;
  linhas: LinhaCarrinho[];
  subtotalCentavos: number;
  quantidadeTotal: number;
  adicionar: (restauranteId: string, linha: Omit<LinhaCarrinho, 'chave'>) => void;
  mudarQuantidade: (chave: string, quantidade: number) => void;
  limpar: () => void;
}

const CarrinhoContext = createContext<Carrinho | null>(null);

/** Carrinho de um restaurante por vez. O preço aqui é só uma prévia: o servidor recalcula. */
export function CarrinhoProvider({ children }: { children: ReactNode }) {
  const [restauranteId, setRestauranteId] = useState<string | null>(null);
  const [linhas, setLinhas] = useState<LinhaCarrinho[]>([]);

  const adicionar = useCallback(
    (loja: string, linha: Omit<LinhaCarrinho, 'chave'>) => {
      const chave = `${linha.itemId}|${[...linha.adicionais].sort().join(',')}`;
      setLinhas((atual) => {
        const base = restauranteId === loja ? atual : [];
        const existente = base.find((l) => l.chave === chave);
        return existente
          ? base.map((l) => (l.chave === chave ? { ...l, quantidade: l.quantidade + linha.quantidade } : l))
          : [...base, { ...linha, chave }];
      });
      setRestauranteId(loja);
    },
    [restauranteId],
  );

  const mudarQuantidade = useCallback((chave: string, quantidade: number) => {
    setLinhas((atual) =>
      quantidade <= 0 ? atual.filter((l) => l.chave !== chave) : atual.map((l) => (l.chave === chave ? { ...l, quantidade } : l)),
    );
  }, []);

  const limpar = useCallback(() => {
    setLinhas([]);
    setRestauranteId(null);
  }, []);

  const valor = useMemo(
    () => ({
      restauranteId,
      linhas,
      subtotalCentavos: linhas.reduce((t, l) => t + l.precoUnitarioCentavos * l.quantidade, 0),
      quantidadeTotal: linhas.reduce((t, l) => t + l.quantidade, 0),
      adicionar,
      mudarQuantidade,
      limpar,
    }),
    [restauranteId, linhas, adicionar, mudarQuantidade, limpar],
  );
  return <CarrinhoContext.Provider value={valor}>{children}</CarrinhoContext.Provider>;
}

export function useCarrinho(): Carrinho {
  const c = useContext(CarrinhoContext);
  if (!c) throw new Error('useCarrinho precisa estar dentro de CarrinhoProvider');
  return c;
}
