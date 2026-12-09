import { Image } from 'expo-image';

/** Logomarca do PedeAí (arte enviada pelo Silvio). */
export function LogoPedeAi({ largura = 280 }: { largura?: number }) {
  return (
    <Image
      source={require('@/assets/images/logo-pedeai.png')}
      style={{ width: largura, height: largura / 2.5, alignSelf: 'center' }}
      contentFit="contain"
      accessibilityLabel="PedeAí"
    />
  );
}
