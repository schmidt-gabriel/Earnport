import { useState } from "react";
import { Navigate, Route, Routes } from "react-router-dom";
import { pb } from "./lib/pb";
import { modeHome, savedMode } from "./lib/mode";
import { YearProvider } from "./lib/year";
import Layout from "./components/Layout";
import Login from "./pages/Login";
import Dashboard from "./pages/Dashboard";
import YearComparison from "./pages/YearComparison";
import Taxes from "./pages/Taxes";
import Remittances from "./pages/Remittances";
import Imports from "./pages/Imports";
import Expenses from "./pages/Expenses";
import ProfitDistributions from "./pages/ProfitDistributions";
import Config from "./pages/Config";
import Investments from "./pages/Investments";
import PersonalOverview from "./pages/PersonalOverview";
import InvestmentAccount from "./pages/InvestmentAccount";
import Fiis from "./pages/Fiis";
import CompanyAccount from "./pages/CompanyAccount";
import BankAccount from "./pages/BankAccount";
import CreditCard from "./pages/CreditCard";
import Forecast from "./pages/Forecast";
import Pending from "./pages/Pending";

// Landing route. The CNPJ Dashboard owns "/", so a reload while the Pessoa
// Física side was in use is bounced over to it. It has to be a component (not
// an inline ternary in the `element` prop): that prop is built when App
// renders, which a route change does not do, so the decision would be frozen
// at whatever the mode was on the first render.
function Home() {
  return savedMode() === "pf" ? <Navigate to={modeHome("pf")} replace /> : <Dashboard />;
}

export default function App() {
  const [authed, setAuthed] = useState(pb.authStore.isValid);

  if (!authed) return <Login onAuth={() => setAuthed(true)} />;

  return (
    <YearProvider>
      <Routes>
        <Route element={<Layout />}>
          {/* Dashboard is the landing page of the CNPJ side: month + year
              summary + charts. */}
          <Route index element={<Home />} />
          <Route path="remessas" element={<Remittances />} />
          <Route path="importacoes" element={<Imports />} />
          <Route path="despesas" element={<Expenses />} />
          <Route path="conta" element={<CompanyAccount />} />
          <Route path="lucros" element={<ProfitDistributions />} />
          <Route path="impostos" element={<Taxes />} />
          <Route path="comparativo" element={<YearComparison />} />
          <Route path="pendencias" element={<Pending />} />
          <Route path="pf/pendencias" element={<Pending />} />
          <Route path="config/:section?" element={<Config />} />

          {/* Pessoa Física: geral, conta investimento, renda fixa, FIIs, conta, cartão e previsão. */}
          <Route path="pf/geral" element={<PersonalOverview />} />
          <Route path="pf/conta-investimento" element={<InvestmentAccount />} />
          <Route path="pf" element={<Investments key="renda-fixa" />} />
          <Route path="pf/tesouro" element={<Investments key="tesouro" tesouro />} />
          <Route path="pf/fiis" element={<Fiis />} />
          <Route path="pf/conta" element={<BankAccount />} />
          <Route path="pf/cartao" element={<CreditCard />} />
          <Route path="pf/previsao" element={<Forecast />} />
        </Route>
      </Routes>
    </YearProvider>
  );
}
