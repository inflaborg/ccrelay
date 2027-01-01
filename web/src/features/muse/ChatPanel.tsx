import { useState } from "react";
import { useTranslation } from "react-i18next";
import { FlaskConical, MessagesSquare } from "lucide-react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import Chat from "../chat/Chat";
import { MusePage } from "./MusePage";

export default function ChatPanel({ enabled, visible }: { enabled: boolean; visible: boolean }) {
  const { t } = useTranslation();
  const [selected, setSelected] = useState("chat");
  const tab = enabled ? selected : "chat";
  // Keep the same Chat instance even when experiments are toggled during an active turn.
  return (
    <Tabs value={tab} onValueChange={setSelected} className="min-h-0 flex-1">
      {enabled && (
        <TabsList className="shrink-0 self-center">
          <TabsTrigger value="chat" className="px-4">
            <MessagesSquare className="size-3.5" />
            {t("nav.chat")}
          </TabsTrigger>
          <TabsTrigger value="muse" className="px-4">
            <FlaskConical className="size-3.5 text-teal-400" />
            Muse Code Agent
          </TabsTrigger>
        </TabsList>
      )}
      <TabsContent
        forceMount
        value="chat"
        className="flex min-h-0 flex-col data-[state=inactive]:hidden"
      >
        <Chat />
      </TabsContent>
      {enabled && (
        <TabsContent
          forceMount
          value="muse"
          className="flex min-h-0 flex-col data-[state=inactive]:hidden"
        >
          <MusePage active={visible && tab === "muse"} />
        </TabsContent>
      )}
    </Tabs>
  );
}
