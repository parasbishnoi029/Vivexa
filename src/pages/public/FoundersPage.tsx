import { useState } from "react";
import { motion, AnimatePresence } from "motion/react";
import { PublicNavbar } from "@/components/landing/PublicNavbar";
import { PublicFooter } from "@/components/landing/PublicFooter";
import { AppBackground } from "@/components/layout/AppBackground";
import { SEOHead } from "@/components/seo/SEOHead";
import {
  Github, Linkedin, ExternalLink, Code2, Brain, BarChart3, Sparkles, Rocket,
  Award, BookOpen, Layers, CheckCircle2, ArrowRight, ShieldCheck,
  Cpu, Terminal, Zap, Target, Compass, Briefcase, GraduationCap, ChevronRight
} from "lucide-react";
import { Link } from "react-router-dom";

interface FounderProfile {
  name: string;
  role: string;
  institution: string;
  image: string;
  about: string;
  skills: string[];
  github?: string;
  linkedin?: string;
  portfolio?: string;
  icon: typeof Code2;
  responsibilities: string[];
  projects: {
    title: string;
    desc: string;
    tags: string[];
  }[];
}

export default function FoundersPage() {
  const [hoveredFounder, setHoveredFounder] = useState<string | null>(null);
  const [activeProjectTab, setActiveProjectTab] = useState<Record<string, number>>({
    "Paras": 0,
    "Karunya Sharma": 0,
    "Sarthak Singh": 0
  });

  const founders: FounderProfile[] = [
    {
      name: "Paras",
      role: "Founder & CEO",
      institution: "Applied AI & Data Science @ IIT Jodhpur",
      image: "https://github.com/parasbishnoi029.png",
      about: "Applied AI & Data Science specialist at IIT Jodhpur focused on scalable generative AI architectures, distributed ML data pipelines, and decision intelligence systems. Paras leads executive product strategy, investor relations, and core AI model alignment at Vivexa.",
      skills: ["Executive Strategy", "Applied AI", "PyTorch & Transformers", "Full-Stack Architecture", "MLOps & Cloud"],
      github: "https://github.com/parasbishnoi029",
      linkedin: "https://www.linkedin.com/in/paras029",
      portfolio: "https://parasfolio.qd.je/",
      icon: Code2,
      responsibilities: [
        "Product Direction & Vision Roadmap",
        "Generative AI Causal Inference Design",
        "Enterprise Sales & Investor Relations",
        "Developer Community Leadership"
      ],
      projects: [
        {
          title: "CodeBridge VS Code Extension",
          desc: "A developer productivity extension facilitating real-time context-aware code translation and syntax prediction using locally-optimized transformer models.",
          tags: ["TypeScript", "Transformers", "VS Code API"]
        },
        {
          title: "Neural Network From Scratch",
          desc: "Pure Python & NumPy implementation of multi-layer neural network with backpropagation, custom activation functions, and modular gradient checks.",
          tags: ["Python", "NumPy", "Deep Learning"]
        }
      ]
    },
    {
      name: "Karunya Sharma",
      role: "Co-Founder & CTO",
      institution: "Applied AI & Data Science @ IIT Jodhpur",
      image: "https://github.com/karunyasharma.png",
      about: "Co-Founder & CTO at Vivexa. Passionate about AI research, predictive time-series models, and high-throughput real-time database integrations. Karunya architected Vivexa's high-performance query execution kernel and automated LLM agent pipeline.",
      skills: ["CTO Leadership", "Machine Learning", "Generative AI", "Distributed Systems", "Python & Rust Kernel"],
      github: "https://github.com/karunyasharma",
      linkedin: "https://www.linkedin.com/in/karunyasharma",
      portfolio: "https://karunyasharma.github.io/Karunyafolio/",
      icon: Brain,
      responsibilities: [
        "Core Technical Architecture & Engine",
        "LLM Fine-Testing & Prompt Guardrails",
        "Cluster Performance & Observability",
        "Security, Encryption & Compliance"
      ],
      projects: [
        {
          title: "Karunyafolio Agent Architecture",
          desc: "An intelligent personal agent framework coordinating multiple sub-agents to parse complex markdown files and generate conversational statistics.",
          tags: ["Agentic AI", "NLP", "Python"]
        },
        {
          title: "Time-Series Forecasting Engine",
          desc: "An automated time-series model utilizing Prophet and custom neural regressors to forecast seasonal enterprise metrics with under 5% MAPE error.",
          tags: ["PyTorch", "Prophet", "Time-Series"]
        }
      ]
    },
    {
      name: "Sarthak Singh",
      role: "Co-Founder & Business Analyst",
      institution: "BS in Applied AI and Data Science, IIT Jodhpur (2025–2029)",
      image: "/assets/aistudio/WhatsApp_Image_2026-12-12_at_8.21.46_PM_d0abcb69.jpeg",
      about: "Applied AI & Data Science undergraduate at IIT Jodhpur focused on data-driven business intelligence, analytical problem-solving, and AI-powered innovation. Sarthak bridges business strategy and technology through data analytics, AI research, market intelligence, and intelligent automation. At Vivexa, he contributes to business analysis, strategic development, and translating complex business requirements into scalable technology-driven solutions.",
      skills: [
        "Python",
        "SQL",
        "MySQL",
        "Data Analytics",
        "Data Visualization",
        "Artificial Intelligence",
        "AI Research",
        "Business Analysis",
        "Market Research",
        "Strategic Planning",
        "AI Automation"
      ],
      icon: BarChart3,
      responsibilities: [
        "Business Intelligence & Data Analytics",
        "AI Research & Innovation",
        "Strategic Planning & Market Research",
        "AI Automation & Digital Solutions"
      ],
      projects: [
        {
          title: "CodeSense-AI — Intelligent Code Analysis",
          desc: "An AI-powered code analysis project focused on detecting programming errors, analysing code structures, and generating contextual explanations to improve debugging and developer productivity.",
          tags: ["Python", "AI Code Analysis", "Developer Productivity"]
        }
      ]
    }
  ];

  const timeline = [
    { year: "2026 (Q1)", title: "Idea Inception at IIT Jodhpur", desc: "Paras & Karunya identified massive friction in enterprise decision-making: business leaders waited weeks for data teams to run simple SQL queries." },
    { year: "2026 (Q2)", title: "Vivexa Engine Kernel v1.0", desc: "Engineered automated data cleaning, schema inference, and LLM-assisted SQL synthesis, winning top university tech honors." },
    { year: "2026 (Q3)", title: "Enterprise Platform v3.0 Launch", desc: "Expanded into full decision intelligence with automated forecasting, notebooks, Slack alerts, and enterprise security." }
  ];

  return (
    <div className="relative min-h-screen bg-[#09090b] text-zinc-50 selection:bg-zinc-800/80">
      <SEOHead
        title="Meet the Founders | Paras, Karunya Sharma & Sarthak Singh (IIT Jodhpur) - Vivexa"
        description="Meet the visionaries behind Vivexa AI: Paras (Founder & CEO), Karunya Sharma (Co-Founder & CTO), and Sarthak Singh (Co-Founder & Business Analyst), AI and Data Science innovators from IIT Jodhpur."
        keywords={[
          "Paras Bishnoi",
          "Karunya Sharma",
          "Sarthak Singh",
          "IIT Jodhpur AI Founders",
          "Vivexa Founders",
          "Applied AI IIT Jodhpur",
          "Enterprise Decision Intelligence Founders"
        ]}
        structuredData={[
          {
            "@context": "https://schema.org",
            "@type": "Person",
            "name": "Paras",
            "jobTitle": "Founder & CEO",
            "affiliation": {
              "@type": "Organization",
              "name": "Vivexa AI"
            },
            "alumniOf": "Indian Institute of Technology Jodhpur",
            "url": "https://parasfolio.qd.je/",
            "sameAs": [
              "https://www.linkedin.com/in/paras029",
              "https://github.com/parasbishnoi029"
            ]
          },
          {
            "@context": "https://schema.org",
            "@type": "Person",
            "name": "Karunya Sharma",
            "jobTitle": "Co-Founder & CTO",
            "affiliation": {
              "@type": "Organization",
              "name": "Vivexa AI"
            },
            "alumniOf": "Indian Institute of Technology Jodhpur",
            "url": "https://karunyasharma.github.io/Karunyafolio/",
            "sameAs": [
              "https://www.linkedin.com/in/karunyasharma",
              "https://github.com/karunyasharma"
            ]
          },
          {
            "@context": "https://schema.org",
            "@type": "Person",
            "name": "Sarthak Singh",
            "jobTitle": "Co-Founder & Business Analyst",
            "affiliation": {
              "@type": "Organization",
              "name": "Vivexa AI"
            },
            "alumniOf": "Indian Institute of Technology Jodhpur"
          }
        ]}
      />
      <AppBackground centered={false}>
        <PublicNavbar />

        <main className="pt-28 pb-24 relative z-10 max-w-7xl mx-auto px-6 lg:px-8 space-y-24">
          
          {/* Header Banner */}
          <div className="text-center max-w-3xl mx-auto space-y-6">
            <motion.div
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.35 }}
              className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full bg-zinc-900 border border-zinc-700 text-zinc-200 text-xs font-bold"
            >
              <Sparkles className="h-4 w-4 text-zinc-200" />
              <span>Academic Innovators & Founders</span>
            </motion.div>

            <motion.h1
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.45, delay: 0.05 }}
              className="text-4xl sm:text-6xl font-black tracking-tight leading-tight"
            >
              The Minds Behind <br />
              <span className="text-zinc-50">
                Vivexa's Intelligence
              </span>
            </motion.h1>

            <motion.p
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.45, delay: 0.1 }}
              className="text-zinc-400 text-xs sm:text-sm md:text-base leading-relaxed"
            >
              Vivexa was founded by pioneering AI researchers and systems developers from **IIT Jodhpur**. We are obsessed with replacing complex business bottlenecks with audited, secure, and blazing-fast autonomous agents.
            </motion.p>
          </div>

          {/* Founders Profiles Cards */}
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-8">
            {founders.map((founder, idx) => {
              const Icon = founder.icon;
              const activeProjIdx = activeProjectTab[founder.name] || 0;
              const currentProject = founder.projects[activeProjIdx];

              return (
                <motion.div
                  key={founder.name}
                  initial={{ opacity: 0, y: 35 }}
                  whileInView={{ opacity: 1, y: 0 }}
                  viewport={{ once: true }}
                  transition={{ delay: idx * 0.15 }}
                  onMouseEnter={() => setHoveredFounder(founder.name)}
                  onMouseLeave={() => setHoveredFounder(null)}
                  className={`bg-[#111114] border rounded-3xl p-7 backdrop-blur-xl shadow-2xl flex flex-col justify-between relative overflow-hidden transition-all duration-300 ${
                    hoveredFounder === founder.name
                      ? "border-zinc-700"
                      : "border-zinc-800/80"
                  }`}
                >
                  {/* Decorative background glow */}
                  <div className={`absolute top-0 right-0 w-48 h-48 rounded-full blur-[100px] pointer-events-none transition-opacity duration-500 ${
                    hoveredFounder === founder.name ? "bg-zinc-900 opacity-100" : "bg-zinc-800/80 opacity-0"
                  }`} />

                  <div className="space-y-6 relative z-10">
                    
                    {/* Header: Photo and Credentials */}
                    <div className="flex flex-col sm:flex-row lg:flex-col xl:flex-row items-center sm:items-start lg:items-center xl:items-start gap-5 text-center sm:text-left lg:text-center xl:text-left">
                      <div className="relative shrink-0 group">
                        {/* Interactive gradient border ring around photo */}
                        <div className="absolute -inset-1 rounded-2xl bg-zinc-100 text-zinc-950 blur opacity-40 group-hover:opacity-100 transition-opacity" />
                        <div className="relative h-24 w-24 rounded-2xl overflow-hidden border border-zinc-800 bg-[#09090b]">
                          <img loading="lazy"
                            src={founder.image}
                            alt={founder.name}
                            referrerPolicy="no-referrer"
                            className="h-full w-full object-cover object-center transition-transform duration-500 group-hover:scale-105"
                            onError={(e) => {
                              // Standard professional avatar fallback if portfolio is temporarily unreachable
                              (e.target as HTMLImageElement).src = `https://ui-avatars.com/api/?name=${encodeURIComponent(founder.name)}&background=0D1117&color=818CF8&size=256&bold=true`;
                            }}
                          />
                        </div>
                        <div className="absolute -bottom-2 -right-2 p-1.5 bg-[#09090b] border border-zinc-800 rounded-lg text-zinc-200">
                          <Icon className="h-4 w-4" />
                        </div>
                      </div>

                      <div className="space-y-1">
                        <h2 className="text-2xl font-black text-zinc-100">{founder.name}</h2>
                        <div className="text-xs font-bold text-zinc-200 uppercase tracking-widest">{founder.role}</div>
                        
                        <div className="flex items-start justify-center sm:justify-start lg:justify-center xl:justify-start gap-1.5 text-xs text-zinc-400 pt-1">
                          <GraduationCap className="h-4 w-4 text-zinc-500 shrink-0 mt-0.5" />
                          <span>{founder.institution}</span>
                        </div>
                      </div>
                    </div>

                    {/* Bio */}
                    <p className="text-xs text-zinc-300 leading-relaxed pt-2">
                      {founder.about}
                    </p>

                    {/* Responsibilities Grid */}
                    <div className="space-y-2.5">
                      <div className="text-[10px] font-bold text-zinc-500 uppercase tracking-widest flex items-center gap-1.5">
                        <Briefcase className="h-3.5 w-3.5" />
                        <span>Core Directives</span>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2 gap-2">
                        {founder.responsibilities.map((resp, i) => (
                          <div key={i} className="flex items-center gap-2 bg-[#09090b]/40 p-2.5 rounded-xl border border-zinc-800/40 text-[11px] text-zinc-300">
                            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
                            <span>{resp}</span>
                          </div>
                        ))}
                      </div>
                    </div>

                    {/* Interactive Portfolio Projects section (Added from portfolios) */}
                    <div className="bg-[#09090b]/60 rounded-2xl border border-zinc-800/80 p-4 space-y-3">
                      <div className="flex items-center justify-between">
                        <span className="text-[10px] font-bold text-zinc-500 uppercase tracking-widest font-mono">Portfolio Highlights</span>
                        <div className="flex gap-1">
                          {founder.projects.map((_, pIdx) => (
                            <button
                              key={pIdx}
                              onClick={() => setActiveProjectTab(prev => ({ ...prev, [founder.name]: pIdx }))}
                              className={`h-1.5 w-4 rounded-full transition-all ${
                                activeProjIdx === pIdx ? "bg-zinc-100 text-zinc-950" : "bg-zinc-800 hover:bg-zinc-700"
                              }`}
                              title={`Project ${pIdx + 1}`}
                            />
                          ))}
                        </div>
                      </div>

                      <AnimatePresence mode="wait">
                        <motion.div
                          key={activeProjIdx}
                          initial={{ opacity: 0, x: 5 }}
                          animate={{ opacity: 1, x: 0 }}
                          exit={{ opacity: 0, x: -5 }}
                          transition={{ duration: 0.15 }}
                          className="space-y-1.5"
                        >
                          <div className="text-xs font-bold text-zinc-200 flex items-center gap-1">
                            <span>{currentProject.title}</span>
                            <ArrowRight className="h-3 w-3 opacity-60" />
                          </div>
                          <p className="text-[11px] text-zinc-400 leading-relaxed">
                            {currentProject.desc}
                          </p>
                          <div className="flex flex-wrap gap-1 pt-1">
                            {currentProject.tags.map(tag => (
                              <span key={tag} className="px-2 py-0.5 bg-zinc-900 text-[9px] text-zinc-200 font-mono rounded">
                                {tag}
                              </span>
                            ))}
                          </div>
                        </motion.div>
                      </AnimatePresence>
                    </div>

                    {/* Skill Badges */}
                    <div className="flex flex-wrap gap-1.5 pt-2">
                      {founder.skills.map((sk) => (
                        <span key={sk} className="px-2.5 py-1 bg-[#09090b] border border-zinc-900 rounded-lg text-[10px] font-medium text-zinc-400">
                          {sk}
                        </span>
                      ))}
                    </div>
                  </div>

                  {/* Social & Portfolio Links */}
                  <div className="pt-6 mt-6 border-t border-zinc-800/60 flex items-center justify-between gap-3 relative z-10 bg-transparent">
                    {founder.portfolio ? (
                      <a
                        href={founder.portfolio}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-2 text-xs font-bold text-zinc-50 bg-zinc-900 hover:bg-zinc-800/80 border border-zinc-700 px-4 py-2 rounded-xl transition-all"
                      >
                        <ExternalLink className="h-3.5 w-3.5" /> Visit Full Portfolio
                      </a>
                    ) : (
                      <span className="inline-flex items-center gap-2 text-xs font-bold text-zinc-300 bg-[#09090b] border border-zinc-800 px-4 py-2 rounded-xl">
                        <GraduationCap className="h-3.5 w-3.5 text-zinc-400" /> IIT Jodhpur • 2025–2029
                      </span>
                    )}

                    {(founder.github || founder.linkedin) && (
                      <div className="flex items-center gap-2">
                        {founder.github && (
                          <a
                            href={founder.github}
                            target="_blank"
                            rel="noreferrer"
                            className="p-2.5 bg-[#09090b] border border-zinc-900 rounded-xl text-zinc-400 hover:text-zinc-50 hover:border-zinc-700 transition-all"
                            title="GitHub Profile"
                          >
                            <Github className="h-4 w-4" />
                          </a>
                        )}
                        {founder.linkedin && (
                          <a
                            href={founder.linkedin}
                            target="_blank"
                            rel="noreferrer"
                            className="p-2.5 bg-[#09090b] border border-zinc-900 rounded-xl text-zinc-400 hover:text-zinc-50 hover:border-zinc-700 transition-all"
                            title="LinkedIn Network"
                          >
                            <Linkedin className="h-4 w-4" />
                          </a>
                        )}
                      </div>
                    )}
                  </div>
                </motion.div>
              );
            })}
          </div>

          {/* Academic Inception & Mission details */}
          <div className="bg-[#111114] border border-zinc-800/80 rounded-3xl p-8 backdrop-blur-xl space-y-8 relative overflow-hidden">
            <div className="absolute top-0 right-0 w-64 h-64 bg-zinc-900 rounded-full blur-[100px] pointer-events-none" />
            <div className="max-w-3xl space-y-2">
              <h2 className="text-2xl font-black text-zinc-50 flex items-center gap-2">
                <Compass className="h-6 w-6 text-zinc-200 animate-pulse" />
                <span>The Research Genesis</span>
              </h2>
              <p className="text-xs sm:text-sm text-zinc-300 leading-relaxed">
                While researching deep learning mechanisms and relational databases at IIT Jodhpur, we noticed a critical flaw in modern corporate architectures: enterprise operations possess vast data lakes but suffer from long BI queues and slow SQL hand-coding. Vivexa bridges this gap by embedding a fully automated, SOC2-compliant, virtual Senior Data Scientist directly into Slack, email, and corporate workflows.
              </p>
            </div>

            {/* Timeline */}
            <div className="grid md:grid-cols-3 gap-6 pt-6 border-t border-zinc-800/60">
              {timeline.map((item, i) => (
                <div key={i} className="p-5 bg-[#09090b]/40 rounded-2xl border border-zinc-800 space-y-1 hover:border-zinc-700 transition-colors">
                  <div className="text-xs font-mono font-bold text-zinc-200">{item.year}</div>
                  <div className="text-sm font-bold text-zinc-100">{item.title}</div>
                  <div className="text-xs text-zinc-400 leading-relaxed pt-1">{item.desc}</div>
                </div>
              ))}
            </div>
          </div>

          {/* CTA Banner */}
          <div className="bg-[#111114] p-10 rounded-3xl border border-zinc-700 text-center space-y-6">
            <span className="text-[10px] font-bold text-zinc-200 uppercase tracking-widest block">Ready to Begin?</span>
            <h3 className="text-3xl font-black text-zinc-50 max-w-xl mx-auto leading-tight">Automate your enterprise analytics live</h3>
            <p className="text-xs text-zinc-400 max-w-xl mx-auto leading-relaxed">Explore Vivexa with a sandboxed playground or schedule a 1-on-1 walkthrough with Paras, Karunya, and Sarthak today.</p>
            <div className="flex flex-wrap justify-center gap-4 pt-2">
              <Link to="/register" className="px-8 py-3 bg-zinc-100 text-zinc-950 hover:bg-zinc-200 font-bold rounded-xl text-xs shadow-lg transition-transform hover:scale-[1.02]">
                Start Free Trial
              </Link>
              <Link to="/book-demo" className="px-8 py-3 bg-[#111114] hover:bg-zinc-800 text-zinc-200 border border-zinc-800 font-bold rounded-xl text-xs transition-all">
                Schedule Demo
              </Link>
            </div>
          </div>
        </main>

        <PublicFooter />
      </AppBackground>
    </div>
  );
}
