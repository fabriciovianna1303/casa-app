export const metadata = { title: "Privacidade", description: "Quais dados o Hestia guarda e como eles são usados." };

export default function Privacy() {
  return (
    <>
      <h1>Política de privacidade</h1>
      <p>Guardamos só o necessário para o app funcionar, de acordo com a LGPD.</p>
      <h2>O que guardamos</h2>
      <p>Seu nome e e-mail, as casas de que você participa e o que vocês cadastram nelas (listas, preços pagos, receitas, itens da casa e dados do pet).</p>
      <h2>Quem vê</h2>
      <p>Só as pessoas da mesma casa veem os dados dela. Não vendemos nem compartilhamos seus dados.</p>
      <p>Quando você pede para ler uma receita, o texto e a capa do post são enviados ao Gemini, do Google, só para montar a receita. Nenhum outro dado da casa vai junto.</p>
      <p>Quando você cola o link de um produto em Casa, o servidor abre aquela página da loja só para ler nome, preço e foto.</p>
      <h2>Seus direitos</h2>
      <p>Em Ajustes você pode exportar os dados da casa, sair de uma casa e apagar sua conta a qualquer momento.</p>
    </>
  );
}
