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
// sides, and the routines also post CNPJ expenses. A `list` takes the whole width and
// has its own header, for the button that adds beside the title; the rest are cards of
// one width.
interface Section {
  key: string;
  label: string;
  icon: IconName;
  Page: ComponentType<{ title: string }>;
  list?: true;
}
export const configGroups: { label: string; sections: Section[] }[] = [
  {
    label: "CNPJ",
    sections: [
      { key: "clientes", label: "Clientes", icon: "users", Page: Clients, list: true },
      { key: "plataformas", label: "Plataformas", icon: "layers", Page: Platforms, list: true },
      { key: "vencimentos", label: "Vencimentos", icon: "repeat", Page: RecurringServices, list: true },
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
  if (current.list) return <current.Page title={current.label} />;
  return (
    <div className="max-w-xl space-y-6">
      <PageHeader title={current.label} />
      <current.Page title={current.label} />
    </div>
  );
}
