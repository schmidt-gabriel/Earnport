# Cartão de crédito (Pessoa Física)

Aprovado em 22/12/2026.

**Por quê:** ver para onde vai a fatura do cartão e quanto das próximas já está comprometido,
importando o CSV do banco em vez de digitar.

**O que faz** (`/pf/cartao`)
- Importa o CSV (`Data;Estabelecimento;Portador;Valor;Parcela`). O mês da fatura vem do nome do
  arquivo e pode ser corrigido. Reimportar um mês substitui a fatura.
- Mostra total, à vista, parcelado e ainda a vencer; gastos por categoria, com as compras de cada
  uma; e as parcelas já contratadas por fatura futura.
- Infere a categoria pelo nome da loja. A correção vale para a loja em todas as faturas ou, por
  opção, só para aquela compra (e suas outras parcelas).
- Pagamento de fatura é ignorado; estorno abate do total.

**Fora do escopo:** comparação entre meses, outros formatos de CSV, soma na tela Geral.

**Abordagens**
1. **Banco do Earnport (escolhida):** mantém histórico e entra no backup; exige migração.
2. Só no navegador: mais simples, mas os dados se perdem ao trocar de aparelho.
3. Classificar com IA: acerta mais lojas novas, mas envia os gastos para fora e tem custo.

**Restrições:** coleções com sufixo `_invest`, gráficos SVG do próprio projeto, textos curtos.
