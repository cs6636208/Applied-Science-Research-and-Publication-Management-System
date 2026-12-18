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
  const [mobileOpen, setMobileOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);

  // Track scroll position to compact the utility bar smoothly while keeping Navbar locked
  useEffect(() => {
    const handleScroll = () => {
      setScrolled(window.scrollY > 18);
    };
    handleScroll();
    window.addEventListener("scroll", handleScroll, { passive: true });
    return () => window.removeEventListener("scroll", handleScroll);
  }, []);

  return (
    <>
      <header
        className={`fixed top-0 inset-x-0 z-50 w-full transition-all duration-200 ${
          scrolled
            ? "bg-white/95 backdrop-blur-xl border-b border-gray-200/95 shadow-[0_6px_24px_-8px_rgba(15,23,42,0.16),0_2px_6px_-2px_rgba(15,23,42,0.06)]"
            : "bg-white/94 backdrop-blur-md border-b border-gray-200/90 shadow-[0_1px_3px_rgba(15,23,42,0.06),0_6px_16px_-6px_rgba(15,23,42,0.07)]"
        }`}
      >
        {/* Subtle 3px institutional top rule */}
        <div className="h-[3px] w-full bg-gradient-to-r from-[#EAB308] via-[#EA580C] to-[#B91C1C]" />

        {/* Official Institutional Utility Bar — smoothly collapses when scrolled */}
        <div
          className={`hidden sm:block overflow-hidden bg-[#F7F6F3] transition-all duration-200 ${
            scrolled
              ? "max-h-0 border-b-0 opacity-0"
              : "max-h-10 border-b border-gray-200/80 opacity-100"
          }`}
        >
          <div className="mx-auto flex max-w-7xl items-center justify-between px-4 py-1.5 text-[11px] text-gray-600 sm:px-6 lg:px-8">
            <span className="font-medium text-gray-700">
              คณะวิทยาศาสตร์ประยุกต์ มหาวิทยาลัยเทคโนโลยีพระจอมเกล้าพระนครเหนือ
            </span>
            <div className="flex items-center gap-4">
              <span>ส่วนงานวิจัย สำนักงานคณบดี • โทร. 02-555-2000 ต่อ 4243</span>
              <span className="text-gray-300">|</span>
              <span className="font-semibold text-[#B45309]">ปีงบประมาณ พ.ศ. 2569</span>
            </div>
          </div>
        </div>

        {/* Main Locked Header Row: Logo on Left, Navigation Menu Aligned Right */}
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-6 px-4 sm:px-6 lg:px-8">
          {/* Brand Logo Only */}
          <Link
            href="/"
            onMouseEnter={() => prefetchRouteData("/")}
            aria-label="หน้าแรก ระบบบริหารจัดการงานวิจัยและผลงานตีพิมพ์ คณะวิทยาศาสตร์ประยุกต์"
            className="flex items-center shrink-0 transition-transform duration-150 hover:scale-[1.03]"
          >
            <img
              src="/sci-kmutnb-logo.png"
              alt="ตราคณะวิทยาศาสตร์ประยุกต์ มจพ."
              className="h-11 w-11 object-contain drop-shadow-[0_2px_4px_rgba(15,23,42,0.12)]"
            />
          </Link>

          {/* Desktop Navigation — Aligned Right with Hover Prefetching */}
          <nav
            className="hidden lg:flex h-full items-center gap-1 ml-auto"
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
                  className={`relative flex h-full items-center px-3.5 text-[13px] font-medium transition-colors ${
                    isActive
                      ? "text-[#C2410C] font-semibold"
                      : "text-gray-600 hover:text-gray-950"
                  }`}
                >
                  {item.label}
                  {isActive && (
                    <span className="absolute inset-x-3 bottom-0 h-[2.5px] rounded-t-full bg-gradient-to-r from-[#EA580C] to-[#C2410C]" />
                  )}
                </Link>
              );
            })}
          </nav>

          {/* Mobile Menu Button */}
          <button
            type="button"
            onClick={() => setMobileOpen((prev) => !prev)}
            className="lg:hidden inline-flex items-center justify-center rounded-lg border border-gray-200 bg-white p-2 text-gray-600 shadow-2xs hover:bg-gray-50 hover:text-gray-900"
            aria-label="เปิดหรือปิดเมนูหลัก"
          >
            {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        </div>

        {/* Mobile Drawer */}
        {mobileOpen && (
          <nav
            className="lg:hidden border-t border-gray-200 bg-white/98 px-4 py-2 space-y-0.5 shadow-lg"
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
                  className={`block rounded-lg px-3 py-2.5 text-sm font-medium ${
                    isActive
                      ? "bg-orange-50 text-[#C2410C] font-semibold"
                      : "text-gray-700 hover:bg-gray-50"
                  }`}
                >
                  {item.label}
                </Link>
              );
            })}
          </nav>
        )}
      </header>

      {/* Fixed Header Spacer so page content never slides under locked Navbar */}
      <div className="h-[67px] sm:h-[96px] shrink-0" aria-hidden="true" />
    </>
  );
}
