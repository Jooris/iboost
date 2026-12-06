import { Body, Controller, Get, Param, Patch, Post, Query } from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import { Can } from '@nestjs/authorization';
import { isImmoUser, type Actor } from '../auth/actor.js';
import { uuidSchema } from '../config/config.schemas.js';
import { CatalogPolicy } from './catalog.policy.js';
import {
  createItemSchema,
  createMethodSchema,
  listItemsSchema,
  suggestMethodsSchema,
  updateItemSchema,
  updateMethodSchema,
  type CreateItem,
  type CreateMethod,
  type ListItems,
  type SuggestMethods,
  type UpdateItem,
  type UpdateMethod,
} from './catalog.schemas.js';
import { ItemsService } from './items.service.js';
import { MethodsService } from './methods.service.js';

@Controller()
export class CatalogController {
  constructor(
    private readonly items: ItemsService,
    private readonly methods: MethodsService,
  ) {}

  @Get('items')
  @Can(CatalogPolicy, 'read')
  listItems(@CurrentUser() actor: Actor, @Query({ schema: listItemsSchema }) query: ListItems) {
    return this.items.list(actor, query);
  }

  @Get('items/:id')
  @Can(CatalogPolicy, 'read')
  getItem(@CurrentUser() actor: Actor, @Param('id', { schema: uuidSchema }) id: string) {
    return this.items.get(actor, id);
  }

  @Post('items')
  @Can(CatalogPolicy, 'manage')
  createItem(@Body({ schema: createItemSchema }) body: CreateItem) {
    return this.items.create(body);
  }

  @Patch('items/:id')
  @Can(CatalogPolicy, 'manage')
  updateItem(@Param('id', { schema: uuidSchema }) id: string, @Body({ schema: updateItemSchema }) body: UpdateItem) {
    return this.items.update(id, body);
  }

  /** Declared before :id, which would otherwise take "suggest" as an id. */
  @Get('installation-methods/suggest')
  @Can(CatalogPolicy, 'read')
  suggestMethods(@Query({ schema: suggestMethodsSchema }) query: SuggestMethods) {
    return this.methods.suggest(query);
  }

  @Get('installation-methods')
  @Can(CatalogPolicy, 'read')
  listMethods(@CurrentUser() actor: Actor) {
    return this.methods.list(isImmoUser(actor));
  }

  @Get('installation-methods/:id')
  @Can(CatalogPolicy, 'read')
  getMethod(@CurrentUser() actor: Actor, @Param('id', { schema: uuidSchema }) id: string) {
    return this.methods.get(id, isImmoUser(actor));
  }

  @Post('installation-methods')
  @Can(CatalogPolicy, 'manage')
  createMethod(@Body({ schema: createMethodSchema }) body: CreateMethod) {
    return this.methods.create(body);
  }

  @Patch('installation-methods/:id')
  @Can(CatalogPolicy, 'manage')
  updateMethod(@Param('id', { schema: uuidSchema }) id: string, @Body({ schema: updateMethodSchema }) body: UpdateMethod) {
    return this.methods.update(id, body);
  }
}
