import Link from "next/link";
import { ExternalLink } from "lucide-react";

export default function Footer() {
  return (
    <footer className="mt-auto border-t border-gray-200 bg-white text-gray-600">
      <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
        <div className="flex flex-col gap-6 md:flex-row md:items-start md:justify-between">
          <div className="flex items-start gap-3.5 max-w-md">
            <img
              src="/sci-kmutnb-logo.png"
              alt="ตราคณะวิทยาศาสตร์ประยุกต์ มจพ."
              className="h-11 w-11 shrink-0 object-contain"
            />
            <div className="space-y-1">
              <p className="font-heading text-sm font-semibold text-gray-900">
                คณะวิทยาศาสตร์ประยุกต์ มหาวิทยาลัยเทคโนโลยีพระจอมเกล้าพระนครเหนือ
              </p>
              <p className="text-xs leading-relaxed text-gray-500">
                1518 ถนนประชาราษฎร์ 1 แขวงวงศ์สว่าง เขตบางซื่อ กรุงเทพมหานคร 10800
                <br />
                ส่วนงานวิจัย สำนักงานคณบดี • โทร. 02-555-2000 ต่อ 4243
              </p>
            </div>
          </div>

          <div className="flex flex-wrap gap-x-8 gap-y-4 text-xs">
            <div className="space-y-2">
              <p className="font-heading font-semibold text-gray-900">เมนูระบบ</p>
              <ul className="space-y-1.5 text-gray-600">
                <li>
                  <Link href="/records" className="hover:text-[#C2410C] transition">
                    ทะเบียนผลงานตีพิมพ์
                  </Link>
                </li>
                <li>
                  <Link href="/projects" className="hover:text-[#C2410C] transition">
                    ทะเบียนทุนและโครงการวิจัย
                  </Link>
                </li>
                <li>
                  <Link href="/researchers" className="hover:text-[#C2410C] transition">
                    ทำเนียบคณาจารย์และนักวิจัย
                  </Link>
                </li>
                <li>
                  <Link href="/upload" className="hover:text-[#C2410C] transition">
                    นำเข้าข้อมูล Excel
                  </Link>
                </li>
              </ul>
            </div>

            <div className="space-y-2">
              <p className="font-heading font-semibold text-gray-900">ระบบที่เกี่ยวข้อง</p>
              <ul className="space-y-1.5 text-gray-600">
                <li>
                  <a
                    href="https://research.kmutnb.ac.th/"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 hover:text-[#C2410C] transition"
                  >
                    <span>ฐานข้อมูลงานวิจัย มจพ.</span>
                    <ExternalLink className="h-3 w-3" />
                  </a>
                </li>
                <li>
                  <a
                    href="http://sci.kmutnb.ac.th/rp/home"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 hover:text-[#C2410C] transition"
                  >
                    <span>ระบบเสนอโครงการวิจัยคณะฯ</span>
                    <ExternalLink className="h-3 w-3" />
                  </a>
                </li>
              </ul>
            </div>
          </div>
        </div>

        <div className="mt-6 flex flex-col sm:flex-row items-center justify-between gap-2 border-t border-gray-100 pt-5 text-[11px] text-gray-400">
          <span>
            © 2026 คณะวิทยาศาสตร์ประยุกต์ มหาวิทยาลัยเทคโนโลยีพระจอมเกล้าพระนครเหนือ
          </span>
          <span>Faculty of Applied Science Research and Publication Management System</span>
        </div>
      </div>
    </footer>
  );
}
