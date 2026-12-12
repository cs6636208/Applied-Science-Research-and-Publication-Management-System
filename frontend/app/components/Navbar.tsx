"use client";

import { useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Menu, X } from "lucide-react";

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

  return (
    <header className="sticky top-0 z-50 w-full bg-white/92 backdrop-blur-md border-b border-gray-200/90 shadow-[0_1px_3px_rgba(15,23,42,0.06),0_6px_16px_-6px_rgba(15,23,42,0.07)]">
      {/* Subtle 2px institutional top rule */}
      <div className="h-[3px] w-full bg-gradient-to-r from-[#EAB308] via-[#EA580C] to-[#B91C1C]" />

      {/* Restrained Utility Bar */}
      <div className="hidden sm:block bg-[#F7F6F3] border-b border-gray-200/80">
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

      {/* Main Header Row */}
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-6 px-4 sm:px-6 lg:px-8">
        {/* Brand Logo Only */}
        <Link
          href="/"
          aria-label="หน้าแรก ระบบบริหารจัดการงานวิจัยและผลงานตีพิมพ์ คณะวิทยาศาสตร์ประยุกต์"
          className="flex items-center shrink-0"
        >
          <img
            src="/sci-kmutnb-logo.png"
            alt="ตราคณะวิทยาศาสตร์ประยุกต์ มจพ."
            className="h-11 w-11 object-contain"
          />
        </Link>

        {/* Desktop Navigation — Classic Underlined Institutional Nav */}
        <nav className="hidden lg:flex h-full items-center gap-1" aria-label="เมนูหลัก">
          {NAV_ITEMS.map((item) => {
            const isActive =
              item.href === "/" ? pathname === "/" : pathname.startsWith(item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`relative flex h-full items-center px-3.5 text-[13px] font-medium transition-colors ${
                  isActive
                    ? "text-[#C2410C] font-semibold"
                    : "text-gray-600 hover:text-gray-900"
                }`}
              >
                {item.label}
                {isActive && (
                  <span className="absolute inset-x-3 bottom-0 h-[2px] bg-[#C2410C]" />
                )}
              </Link>
            );
          })}
        </nav>

        {/* Mobile Menu Button */}
        <button
          type="button"
          onClick={() => setMobileOpen((prev) => !prev)}
          className="lg:hidden inline-flex items-center justify-center rounded-md border border-gray-200 p-2 text-gray-600 hover:bg-gray-50 hover:text-gray-900"
          aria-label="เปิดหรือปิดเมนูหลัก"
        >
          {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
        </button>
      </div>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <nav
          className="lg:hidden border-t border-gray-200 bg-white px-4 py-2 space-y-0.5"
          aria-label="เมนูมือถือ"
        >
          {NAV_ITEMS.map((item) => {
            const isActive =
              item.href === "/" ? pathname === "/" : pathname.startsWith(item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                onClick={() => setMobileOpen(false)}
                className={`block rounded-md px-3 py-2.5 text-sm font-medium ${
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
  );
}
