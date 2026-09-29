import { useTheme } from "next-themes"
import { Toaster as Sonner, toast } from "sonner"

const Toaster = ({
  ...props
}) => {
  const { theme = "system" } = useTheme()

  return (
    <Sonner
      theme={theme}
      className="toaster group"
      toastOptions={{
        classNames: {
          toast:
            "group toast data-[styled=true]:bg-[#4A0E1C] data-[styled=true]:text-white data-[styled=true]:border data-[styled=true]:border-white/20 data-[styled=true]:shadow-xl data-[styled=true]:rounded-xl data-[styled=true]:px-3.5 data-[styled=true]:py-2 data-[styled=true]:text-xs data-[styled=true]:font-medium data-[styled=true]:flex data-[styled=true]:items-center data-[styled=true]:justify-start data-[styled=true]:text-left data-[styled=true]:gap-2 data-[styled=false]:!bg-transparent data-[styled=false]:!border-0 data-[styled=false]:!p-0 data-[styled=false]:!shadow-none data-[styled=false]:!rounded-none",
          title: "group-[.toast]:text-xs group-[.toast]:font-semibold group-[.toast]:text-white group-[.toast]:leading-snug text-left",
          description: "group-[.toast]:text-[11px] group-[.toast]:text-white/80 group-[.toast]:leading-tight text-left mt-0.5",
          actionButton:
            "group-[.toast]:bg-white group-[.toast]:text-[#4A0E1C] group-[.toast]:font-bold group-[.toast]:rounded-xl group-[.toast]:px-3 group-[.toast]:py-1 group-[.toast]:text-xs",
          cancelButton:
            "group-[.toast]:bg-white/20 group-[.toast]:text-white group-[.toast]:rounded-xl group-[.toast]:px-3 group-[.toast]:py-1 group-[.toast]:text-xs",
          icon: "group-[.toast]:shrink-0",
        },
      }}
      {...props} />
  );
}

export { Toaster, toast }

