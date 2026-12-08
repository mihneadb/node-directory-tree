import { Stats } from "fs";

declare function directoryTree<
  TCustomFile extends Record<string, any> = Record<string, any>,
  TCustomDir extends Record<string, any> = Record<string, any>,
  TCustomResult extends Record<string, any> = TCustomFile & TCustomDir
>(
  path: string,
  options?: directoryTree.DirectoryTreeOptions | null,
  onEachFile?: directoryTree.DirectoryTreeCallback<TCustomFile> | null,
  onEachDirectory?: directoryTree.DirectoryTreeCallback<TCustomDir> | null
): directoryTree.DirectoryTree<TCustomResult> | null;

export as namespace directoryTree;

declare namespace directoryTree {
  export type StatsDataKey = {
    [K in keyof Stats]: Stats[K] extends (...args: any[]) => any ? never : K;
  }[keyof Stats];

  export interface DirectoryTree<C extends Record<string, any> = Record<string, any>>
    extends Partial<Pick<Stats, StatsDataKey>> {
    path: string;
    name: string;
    size?: number;
    type?: "directory" | "file";
    children?: DirectoryTree<C>[];
    extension?: string;
    isSymbolicLink?: boolean;
    truncated?: boolean;
    custom?: C;
  }

  export interface DirectoryTreeOptions {
    normalizePath?: boolean;
    exclude?: RegExp | readonly RegExp[];
    match?: RegExp | readonly RegExp[];
    attributes?: readonly (StatsDataKey | "type" | "extension")[];
    extensions?: RegExp;
    /** Defaults to false. */
    followSymlinks?: boolean;
    stayInRoot?: boolean;
    maxEntries?: number;
    depth?: number;
    sort?: boolean | DirectoryTreeComparator | null | undefined;
    onError?: DirectoryTreeErrorCallback | null | undefined;
  }

  export type DirectoryTreeComparator = (
    a: DirectoryTree,
    b: DirectoryTree
  ) => number;

  export type DirectoryTreeErrorCallback = (
    err: NodeJS.ErrnoException,
    path: string
  ) => void;

  export type DirectoryTreeCallback<TCustom extends Record<string, any> = Record<string, any>> = (
    item: DirectoryTree<TCustom>,
    path: string,
    stats: Stats
  ) => void;

  export type DirectoryTreeAsyncCallback<TCustom extends Record<string, any> = Record<string, any>> = (
    item: DirectoryTree<TCustom>,
    path: string,
    stats: Stats
  ) => unknown;

  export type DirectoryTreeAsyncErrorCallback = (
    err: NodeJS.ErrnoException,
    path: string
  ) => unknown;

  export interface DirectoryTreeAsyncOptions extends Omit<DirectoryTreeOptions, "onError"> {
    onError?: DirectoryTreeAsyncErrorCallback | null | undefined;
  }

  export function async<
    TCustomFile extends Record<string, any> = Record<string, any>,
    TCustomDir extends Record<string, any> = Record<string, any>,
    TCustomResult extends Record<string, any> = TCustomFile & TCustomDir
  >(
    path: string,
    options?: DirectoryTreeAsyncOptions | null,
    onEachFile?: DirectoryTreeAsyncCallback<TCustomFile> | null,
    onEachDirectory?: DirectoryTreeAsyncCallback<TCustomDir> | null
  ): Promise<DirectoryTree<TCustomResult> | null>;
}

export = directoryTree;
