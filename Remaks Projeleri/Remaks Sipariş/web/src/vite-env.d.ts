/** Vite "?url" eki: dosya derlemeye ayrı varlık olarak kopyalanır, içe aktarma adresini verir. */
declare module '*?url' {
  const url: string;
  export default url;
}
