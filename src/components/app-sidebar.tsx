"use client";

import * as React from "react";
import {
  CoinsIcon,
  Home,
  WorkflowIcon,
  ShieldCheckIcon,
  Workflow,
} from "lucide-react";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  useSidebar,
} from "@/components/ui/sidebar";
import Link from "next/link";
import UserAvailableCreditsBadge from "./UserAvailableCreditsBadge";

// This is sample data
const data = {
  user: {
    name: "Rishab",
    email: "rishab@gmail.com",
    avatar: "/user2.png",
  },
  navMain: [
    {
      title: "Home",
      url: "/",
      icon: Home,
      isActive: true,
    },
    {
      title: "Workflows",
      url: "workflows",
      icon: WorkflowIcon,
      isActive: false,
    },
    {
      title: "Credentials",
      url: "credentials",
      icon: ShieldCheckIcon,
      isActive: false,
    },
    {
      title: "Billing",
      url: "billing",
      icon: CoinsIcon,
      isActive: false,
    },
  ],
};

export function AppSidebar({ ...props }: React.ComponentProps<typeof Sidebar>) {
  const [activeItem, setActiveItem] = React.useState(data.navMain[0]);
  const { setOpen } = useSidebar();

  return (
    <div className="">
      <Sidebar className=" border-r">
        <SidebarHeader>
          <SidebarMenu>
            <SidebarMenuItem>
              <SidebarMenuButton size="lg" asChild className=" md:p-0">
                <Link href="/">
                  <div className="flex aspect-square size-8 items-center justify-center rounded-lg bg-sidebar-primary text-sidebar-primary-foreground">
                    <Workflow className="size-5" />
                  </div>
                  <div className="grid flex-1 text-left text-sm leading-tight">
                    <span className="truncate text-lg font-semibold">
                      Workflow automator
                    </span>
                    <span className="truncate text-xs">
                      Your best workflow automation tool
                    </span>
                  </div>
                </Link>
              </SidebarMenuButton>
            </SidebarMenuItem>
          </SidebarMenu>
        </SidebarHeader>
        <SidebarContent>
          <SidebarGroup>
            <SidebarGroupContent className="px-1.5 md:px-0">
              <SidebarMenu>
                {data.navMain.map((item) => (
                  <SidebarMenuItem key={item.title}>
                    <Link href={item.url}>
                      <SidebarMenuButton
                        tooltip={{
                          children: item.title,
                          hidden: false,
                        }}
                        onClick={() => {
                          setActiveItem(item);
                          setOpen(true);
                        }}
                        isActive={activeItem.title === item.title}
                      >
                        <div className="flex md:2.5  items-center justify-center gap-2">
                          <item.icon size={18} />
                          <span>{item.title}</span>
                        </div>
                      </SidebarMenuButton>
                    </Link>
                  </SidebarMenuItem>
                ))}
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
        </SidebarContent>
        <SidebarFooter className="mb-5">
          <UserAvailableCreditsBadge/>
        </SidebarFooter>
      </Sidebar>
    </div>
  );
}
