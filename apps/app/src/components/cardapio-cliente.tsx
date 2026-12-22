import Ionicons from "@expo/vector-icons/Ionicons";
import { type ComponentProps, useState } from "react";
import { Pressable, ScrollView, View } from "react-native";

import { ThemedText } from "@/components/themed-text";
import { Spacing } from "@/constants/theme";
import { useTheme } from "@/hooks/use-theme";
import type { Cardapio, SaldoFidelidade } from "@/lib/api";

import { ItemParaEscolher, type Selecao } from "./escolher-item";

/** Cardápio para quem vai pedir (link do restaurante ou mesa): o cliente marca a quantidade de cada produto. */
export function CardapioCliente({
  cardapio,
  selecao,
  aoMudar,
  fidelidade,
  soLeitura = false,
}: {
  cardapio: Cardapio;
  selecao: Selecao;
  aoMudar: (s: Selecao) => void;
  /** Delivery e retirada: mostra o cartão de fidelidade em cada produto do programa, com o saldo do cliente logado. */
  fidelidade?: Record<string, SaldoFidelidade>;
  /** Mesa com cardápio manual: o cliente só consulta o cardápio; quem lança o pedido é o garçom. */
  soLeitura?: boolean;
}) {
  const [abaId, setAbaId] = useState<string | null>(null);
  const secoes = [
    ...cardapio.categorias,
    ...(cardapio.semCategoria.length
      ? [{ id: "outros", nome: "Outros", itens: cardapio.semCategoria }]
      : []),
  ].filter((s) => s.itens.length > 0);
  if (secoes.length === 0) {
    return (
      <ThemedText themeColor="textSecondary">
        Este restaurante ainda não publicou o cardápio.
      </ThemedText>
    );
  }
  const atual = secoes.find((s) => s.id === abaId) ?? secoes[0];
  return (
    <>
      {secoes.length > 1 ? (
        <AbasCategorias
          secoes={secoes.map((s) => ({
            id: s.id,
            nome: s.nome,
            escolhidos: s.itens.reduce(
              (t, i) => t + (selecao[i.id]?.quantidade ?? 0),
              0,
            ),
          }))}
          atual={atual.id}
          aoEscolher={setAbaId}
        />
      ) : null}
      <View key={atual.id} style={{ gap: Spacing.two }}>
        <ThemedText type="subtitle" style={{ fontSize: 22, lineHeight: 28 }}>
          {atual.nome}
        </ThemedText>
        {atual.itens.map((item) => (
          <ItemParaEscolher
            key={item.id}
            item={item}
            escolha={selecao[item.id]}
            aoMudar={(e) => aoMudar({ ...selecao, [item.id]: e })}
            mostrarFidelidade={!!fidelidade}
            saldo={fidelidade?.[item.id]}
            soLeitura={soLeitura}
          />
        ))}
      </View>
    </>
  );
}

type NomeIcone = ComponentProps<typeof Ionicons>["name"];

/** Ícone da aba pelo nome da categoria que o restaurante cadastrou. */
function iconeDaCategoria(nome: string): NomeIcone {
  const n = nome
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
  const tem = (...palavras: string[]) => palavras.some((p) => n.includes(p));
  if (tem("cerveja", "chopp", "vinho", "dose", "alcool")) return "beer-outline";
  if (tem("bebida", "suco", "refri", "drink", "agua", "cafe"))
    return "cafe-outline";
  if (tem("sobremesa", "doce", "sorvete", "acai", "bolo", "torta"))
    return "ice-cream-outline";
  if (tem("pizza")) return "pizza-outline";
  if (tem("lanche", "hamburg", "burger", "sanduiche"))
    return "fast-food-outline";
  if (tem("peixe", "sushi", "japon", "frutos do mar")) return "fish-outline";
  if (tem("porc", "petisco", "entrada", "salgado", "tira-gosto"))
    return "nutrition-outline";
  if (tem("salada", "vegano", "vegetariano")) return "leaf-outline";
  if (tem("combo", "promo", "oferta")) return "pricetag-outline";
  if (tem("outros")) return "grid-outline";
  return "restaurant-outline";
}

/** Abas no topo do cardápio: uma por categoria (pratos, bebidas, sobremesas…). */
function AbasCategorias({
  secoes,
  atual,
  aoEscolher,
}: {
  secoes: { id: string; nome: string; escolhidos: number }[];
  atual: string;
  aoEscolher: (id: string) => void;
}) {
  const tema = useTheme();
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      style={{ marginHorizontal: -Spacing.three, flexGrow: 0 }}
      contentContainerStyle={{
        gap: Spacing.two,
        paddingHorizontal: Spacing.three,
        paddingVertical: Spacing.one,
      }}
    >
      {secoes.map((s) => {
        const ativa = s.id === atual;
        const cor = ativa ? tema.onPrimary : tema.text;
        return (
          <Pressable
            key={s.id}
            accessibilityRole="tab"
            accessibilityState={{ selected: ativa }}
            onPress={() => aoEscolher(s.id)}
            style={({ pressed }) => ({
              flexDirection: "row",
              alignItems: "center",
              gap: Spacing.one,
              paddingVertical: 10,
              paddingHorizontal: Spacing.three,
              borderRadius: 999,
              borderWidth: 1,
              borderColor: ativa ? tema.primary : tema.border,
              backgroundColor: ativa ? tema.primary : tema.backgroundElement,
              opacity: pressed ? 0.7 : 1,
            })}
          >
            <Ionicons name={iconeDaCategoria(s.nome)} size={18} color={cor} />
            <ThemedText type="smallBold" style={{ color: cor }}>
              {s.nome}
            </ThemedText>
            {s.escolhidos > 0 ? (
              <View
                style={{
                  minWidth: 20,
                  height: 20,
                  borderRadius: 10,
                  paddingHorizontal: 5,
                  alignItems: "center",
                  justifyContent: "center",
                  backgroundColor: ativa ? tema.onPrimary : tema.primary,
                }}
              >
                <ThemedText
                  type="smallBold"
                  style={{
                    fontSize: 12,
                    lineHeight: 16,
                    color: ativa ? tema.primary : tema.onPrimary,
                  }}
                >
                  {s.escolhidos}
                </ThemedText>
              </View>
            ) : null}
          </Pressable>
        );
      })}
    </ScrollView>
  );
}
