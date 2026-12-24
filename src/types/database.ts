export type PostMetadata = Record<string, string>;

export interface Project {
  id: string;
  slug: string;
  name: string;
  description: string;
  site_title?: string;
  site_intro?: string;
  created_at: string;
  updated_at: string;
}

export interface ProjectInput {
  name: string;
  slug: string;
  description?: string;
}

export interface Post {
  id: string;
  project_id: string;
  slug: string;
  title: string;
  content: string;
  directory: string;
  position: number;
  metadata: PostMetadata;
  is_published: boolean;
  created_at: string;
  updated_at: string;
}

export type PostSummary = Omit<Post, 'content'>;

export interface PostInput {
  title: string;
  slug: string;
  content: string;
  directory?: string;
  position?: number;
  metadata: PostMetadata;
  is_published: boolean;
}

export interface Setting {
  project_id: string;
  key: string;
  value: string;
  updated_at: string;
}

export interface StorageImage {
  path: string;
  name: string;
  publicUrl: string;
  size: number;
  createdAt: string;
  mimeType?: string;
}

export type MemberRole = 'admin' | 'member';
export type MemberStatus = 'pending' | 'approved' | 'rejected';

export interface Member {
  user_id: string;
  email: string;
  role: MemberRole;
  status: MemberStatus;
  created_at: string;
  updated_at: string;
}

export type EditorDefaultView = 'split' | 'write' | 'preview';
export type DefaultPublishStatus = 'draft' | 'published';
export type PrettierProseWrap = 'preserve' | 'always' | 'never';
export type MetadataFieldType = 'text' | 'textarea' | 'url' | 'date' | 'boolean';
export type ThemePreference = 'system' | 'light' | 'dark';

export interface MetadataFieldSchema {
  key: string;
  label?: string;
  type: MetadataFieldType;
  defaultValue?: string;
  required?: boolean;
  placeholder?: string;
}

export interface OrgSettings {
  org_name: string;
  org_description: string;
  default_theme: ThemePreference;
}

export interface AppSettings {
  title_template: string;
  default_content: string;
  default_publish_status: DefaultPublishStatus;
  editor_default_view: EditorDefaultView;
  editor_font_size: number;
  editor_tab_size: 2 | 4;
  editor_highlight: boolean;
  editor_format_on_save: boolean;
  editor_theme: ThemePreference;
  prettier_prose_wrap: PrettierProseWrap;
  prettier_print_width: 80 | 100 | 120;
  prettier_single_quote: boolean;
  metadata_schema: MetadataFieldSchema[];
  directories: string[];
  guest_cms_access: boolean;
  public_drafts_enabled: boolean;
  site_title: string;
  site_intro: string;
  site_url: string;
}
