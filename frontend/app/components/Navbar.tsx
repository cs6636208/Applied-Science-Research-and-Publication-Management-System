"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Menu, X } from "lucide-react";
import { prefetchRouteData } from "@/lib/dataCache";

const NAV_ITEMS = [
  { label: "หน้าแรก", href: "/" },
  { label: "แดชบอร์ดภาพรวม", href: "/dashboard" },
  { label: "ผลงานตีพิมพ์", href: "/records" },
  { label: "ทุนและโครงการวิจัย", href: "/projects" },
  { label: "คณาจารย์และนักวิจัย", href: "/researchers" },
  { label: "นำเข้าข้อมูล Excel", href: "/upload" },
];

export default function Navbar() {
  const pathname = usePathname();
  const isHome = pathname === "/";
  const [mobileOpen, setMobileOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);

  useEffect(() => {
    const handleScroll = () => {
      setScrolled(window.scrollY > 24);
    };
    handleScroll();
    window.addEventListener("scroll", handleScroll, { passive: true });
    return () => window.removeEventListener("scroll", handleScroll);
  }, []);

  // Matches research.kmutnb.ac.th: transparent over Home hero, crisp white when scrolled or on sub-pages
  const isTransparent = isHome && !scrolled && !mobileOpen;

  return (
    <>
      <header
        className={`fixed top-0 inset-x-0 z-50 w-full transition-all duration-200 ${
          isTransparent
            ? "bg-transparent border-b border-transparent"
            : "bg-white border-b border-[#E6E9F4] shadow-[0_2px_10px_rgba(99,115,175,0.08)]"
        }`}
      >
        <div className="flex h-17 w-full items-center justify-between gap-6 px-5 sm:px-8 lg:px-12 xl:px-16">
          {/* Logo left */}
          <Link
            href="/"
            onMouseEnter={() => prefetchRouteData("/")}
            aria-label="หน้าแรก ระบบบริหารจัดการงานวิจัยและผลงานตีพิมพ์ คณะวิทยาศาสตร์ประยุกต์"
            className="flex items-center shrink-0"
          >
            <img
              src="/sci-kmutnb-logo.png"
              alt="ตราคณะวิทยาศาสตร์ประยุกต์ มจพ."
              className="h-11 w-11 object-contain"
            />
          </Link>

          {/* Clean single-row links — mint active state like research.kmutnb.ac.th */}
          <nav
            className="hidden lg:flex items-center gap-6 ml-auto"
            aria-label="เมนูหลัก"
          >
            {NAV_ITEMS.map((item) => {
              const isActive =
                item.href === "/" ? pathname === "/" : pathname.startsWith(item.href);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  prefetch={true}
                  onMouseEnter={() => prefetchRouteData(item.href)}
                  onFocus={() => prefetchRouteData(item.href)}
                  className={`text-[14px] font-medium transition-colors whitespace-nowrap ${
                    isActive
                      ? "text-[#5EC4B2] font-semibold"
                      : isTransparent
                      ? "text-white/95 hover:text-[#7CE0CE]"
                      : "text-[#4B5563] hover:text-[#5EC4B2]"
                  }`}
                >
                  {item.label}
                </Link>
              );
            })}
          </nav>

          {/* Right-side mint button slot reserved for Login / Sign In (future RBAC) */}

          {/* Mobile Menu Button */}
          <button
            type="button"
            onClick={() => setMobileOpen((prev) => !prev)}
            className={`lg:hidden inline-flex items-center justify-center rounded border p-2 transition-colors ${
              isTransparent
                ? "border-white/40 bg-white/10 text-white hover:bg-white/20"
                : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
            }`}
            aria-label="เปิดหรือปิดเมนูหลัก"
          >
            {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        </div>

        {/* Mobile Drawer */}
        {mobileOpen && (
          <nav
            className="lg:hidden border-t border-[#E6E9F4] bg-white px-4 py-3 space-y-1 shadow-md"
            aria-label="เมนูมือถือ"
          >
            {NAV_ITEMS.map((item) => {
              const isActive =
                item.href === "/" ? pathname === "/" : pathname.startsWith(item.href);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  prefetch={true}
                  onTouchStart={() => prefetchRouteData(item.href)}
                  onClick={() => setMobileOpen(false)}
                  className={`block rounded px-3 py-2 text-sm font-medium transition-colors ${
                    isActive
                      ? "bg-[#EFFAF8] text-[#3FA896] font-semibold"
                      : "text-[#4B5563] hover:bg-[#F5F6FB]"
                  }`}
                >
                  {item.label}
                </Link>
              );
            })}
          </nav>
        )}
      </header>

      {/* Only reserve top spacer on sub-pages; Home hero extends cleanly beneath transparent navbar */}
      {!isHome && <div className="h-17 shrink-0" aria-hidden="true" />}
    </>
  );
}
