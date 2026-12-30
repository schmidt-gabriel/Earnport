import { useState } from "react";
import { Navigate, Route, Routes, useLocation } from "react-router-dom";
import { pb } from "./lib/pb";
import { savedMode } from "./lib/mode";
import { ROUTES, redirectOf } from "./lib/routes";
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

const { pj, pf } = ROUTES;

// An address without a page of its own: "/", a bare side, or one that moved. Outside
// the Layout, which would remember the wrong side. It has to be a component, as an
// element built by App would be frozen at the side of its first render.
function Elsewhere() {
  const { pathname, search, hash } = useLocation();
  const to = redirectOf(pathname, search, savedMode());
  return to ? <Navigate to={{ pathname: to, search, hash }} replace /> : null;
}

export default function App() {
  const [authed, setAuthed] = useState(pb.authStore.isValid);

  if (!authed) return <Login onAuth={() => setAuthed(true)} />;

  return (
    <YearProvider>
      <Routes>
        <Route element={<Layout />}>
          <Route path={pj.overview} element={<Dashboard />} />
          <Route path={pj.remittances} element={<Remittances />} />
          <Route path={pj.imports} element={<Imports />} />
          <Route path={pj.expenses} element={<Expenses />} />
          <Route path={pj.account} element={<CompanyAccount />} />
          <Route path={pj.profits} element={<ProfitDistributions />} />
          <Route path={pj.taxes} element={<Taxes />} />
          <Route path={pj.comparison} element={<YearComparison />} />
          <Route path={pj.pending} element={<Pending />} />

          <Route path={pf.overview} element={<PersonalOverview />} />
          <Route path={pf.investmentAccount} element={<InvestmentAccount />} />
          <Route path={pf.fixedIncome} element={<Investments key="renda-fixa" />} />
          <Route path={pf.tesouro} element={<Investments key="tesouro" tesouro />} />
          <Route path={pf.fiis} element={<Fiis />} />
          <Route path={pf.account} element={<BankAccount />} />
          <Route path={pf.card} element={<CreditCard />} />
          <Route path={pf.forecast} element={<Forecast />} />
          <Route path={pf.pending} element={<Pending />} />

          <Route path="config/:section?" element={<Config />} />
        </Route>
        <Route path="*" element={<Elsewhere />} />
      </Routes>
    </YearProvider>
  );
}
