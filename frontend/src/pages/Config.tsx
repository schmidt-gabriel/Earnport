import { Navigate, useParams } from "react-router-dom";
import Clients from "./Clients";
import Platforms from "./Platforms";
import RecurringServices from "./RecurringServices";
import Export from "./Export";
import Account from "./Account";
import Maintenance from "./Maintenance";
import CardDaysForm from "./CardDaysForm";
import Notifications from "./Notifications";
import Rates from "./Rates";
import Preferences from "./Preferences";
import { PageHeader } from "../components/ui";

// Each section lives at /config/<key>; the sidebar (Layout) lists them in
// these groups. "Rotinas" is shared: it posts CNPJ expenses and sends the
// Pessoa Física maturity notices.
export const configGroups = [
  {
    label: "CNPJ",
    sections: [
      { key: "clientes", label: "Clientes", Page: Clients },
      { key: "plataformas", label: "Plataformas", Page: Platforms },
      { key: "vencimentos", label: "Vencimentos", Page: RecurringServices },
    ],
  },
  {
    label: "Pessoa Física",
    sections: [
      { key: "taxas", label: "Taxas", Page: Rates },
      { key: "cartao", label: "Cartão", Page: CardDaysForm },
      { key: "notificacoes", label: "Notificações", Page: Notifications },
    ],
  },
  {
    label: "Geral",
    sections: [
      { key: "dados", label: "Dados", Page: Export },
      { key: "rotinas", label: "Rotinas", Page: Maintenance },
      { key: "usuario", label: "Usuário", Page: Account },
      { key: "preferencias", label: "Preferências", Page: Preferences },
    ],
  },
];
const sections = configGroups.flatMap((g) => g.sections);

export default function Config() {
  const { section } = useParams();
  const current = sections.find((s) => s.key === section);
  if (!current) return <Navigate to={`/config/${sections[0].key}`} replace />;
  return (
    <div className="space-y-6">
      <PageHeader title={current.label} />
      <current.Page />
    </div>
  );
}
