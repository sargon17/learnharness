import type { StoryScene } from "../../src/core/story.ts";

export const logoLessons: Record<string,StoryScene[]> = {
	frameworks:[{
		title:"Writing a component",
		say:"In {react}React, you can write markup inside JavaScript using JSX. In {vue}Vue, a template can sit alongside a script in the same component file.",
		parts:[{kind:"pair",id:"p",left:{title:"React",icon:"code",points:["JSX","Inside JS"]},right:{title:"Vue",icon:"code",points:["Template","Beside script"]}}],
		hidden:[],
		moves:[["react","focus","p.left"],["vue","focus","p.right"]]
	}],
	request:[{
		title:"Loading your profile",
		say:"When you open your profile, {ui}React asks the server for your details. {api}Node handles the request and queries {db}Postgres for your saved profile.",
		parts:[{kind:"flow",id:"f",nodes:[{id:"ui",text:"React",icon:"web"},{id:"api",text:"Node.js",icon:"server"},{id:"db",text:"PostgreSQL",icon:"database"}],links:[["ui","api"],["api","db"]]}],
		hidden:["f.api","f.db"],
		moves:[["ui","focus","f.ui"],["api","show","f.api"],["api","focus","f.api"],["db","show","f.db"],["db","focus","f.db"]]
	}]
};
