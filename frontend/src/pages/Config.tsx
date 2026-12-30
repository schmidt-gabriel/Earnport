import type { ComponentType } from "react";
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
import type { IconName } from "../components/cardIcons";
import { PageHeader } from "../components/ui";

// Each section lives at /config/<key>; the sidebar (Layout) lists them in
// these groups. "Notificações" and "Rotinas" are shared: the notices are of both
// sides, and the routines also post CNPJ expenses.
export const configGroups: {
  label: string;
  sections: { key: string; label: string; icon: IconName; Page: ComponentType }[];
}[] = [
  {
    label: "CNPJ",
    sections: [
      { key: "clientes", label: "Clientes", icon: "users", Page: Clients },
      { key: "plataformas", label: "Plataformas", icon: "layers", Page: Platforms },
      { key: "vencimentos", label: "Vencimentos", icon: "repeat", Page: RecurringServices },
    ],
  },
  {
    label: "CPF",
    sections: [
      { key: "taxas", label: "Taxas", icon: "percent", Page: Rates },
      { key: "cartao", label: "Cartão", icon: "card", Page: CardDaysForm },
    ],
  },
  {
    label: "Geral",
    sections: [
      { key: "dados", label: "Dados", icon: "database", Page: Export },
      { key: "notificacoes", label: "Notificações", icon: "bell", Page: Notifications },
      { key: "rotinas", label: "Rotinas", icon: "clock", Page: Maintenance },
      { key: "usuario", label: "Usuário", icon: "user", Page: Account },
      { key: "preferencias", label: "Preferências", icon: "sliders", Page: Preferences },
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
